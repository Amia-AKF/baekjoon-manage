import * as vscode from 'vscode';
import * as path from 'path';
import { APIErrorCode, ClientErrorCode, isNotionClientError } from '@notionhq/client';
import { Logger } from '../logger/logger';
import { File_service } from '../services/file_service';
import { Backup_destination, Backup_page, Notion_service } from '../services/notion/notion';
import { Backup_details, Solution_backup } from '../services/notion/page';
import { Local_problem_info } from '../types/problem';

const custom_tag = '기타(직접 입력)';
const languages = new Map<string, string>([
    ['py', 'python'], ['js', 'javascript'], ['ts', 'typescript'], ['java', 'java'],
    ['c', 'c'], ['cpp', 'c++'], ['cs', 'c#'],
]);

interface Connection {
    service: Notion_service;
    destination: Backup_destination;
}

export class Notion_manager {
    private uploading = false;

    constructor(private logger: Logger, private context: vscode.ExtensionContext, private file_service: File_service) {}

    public async configure(change?: 'token' | 'database'): Promise<void> {
        try {
            const config = this.config();
            const saved_token = await this.context.secrets.get('notion_token');
            const saved_database_id = this.database_id(config);
            const token = !saved_token || change === 'token'
                ? (await vscode.window.showInputBox({
                    prompt: 'Notion 연동 토큰을 입력하세요.',
                    password: true,
                    ignoreFocusOut: true,
                    validateInput: value => value.trim() ? undefined : '토큰을 입력해 주세요.',
                }))?.trim()
                : saved_token;
            if (!token) {
                return;
            }

            const database_id = !saved_database_id || change === 'database'
                ? this.normalize_database_id(await vscode.window.showInputBox({
                    prompt: '풀이를 저장할 Notion 데이터 소스 ID 또는 데이터베이스 ID를 입력하세요.',
                    value: saved_database_id,
                    ignoreFocusOut: true,
                    validateInput: value => this.normalize_database_id(value) ? undefined : '데이터 소스 또는 데이터베이스의 32자리 ID를 입력해 주세요. 하이픈도 허용됩니다.',
                }))
                : saved_database_id;
            if (!database_id) {
                return;
            }

            const connection = await this.connect(token, database_id, true);
            if (!connection) {
                return;
            }
            const database_setting = config.inspect<string>('database_id');
            const use_workspace_setting = database_setting?.workspaceValue !== undefined;
            const target = use_workspace_setting ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
            const previous_id = use_workspace_setting ? database_setting?.workspaceValue : database_setting?.globalValue;
            if (database_id !== saved_database_id) {
                await config.update('database_id', database_id, target);
            }
            try {
                if (token !== saved_token) {
                    await this.context.secrets.store('notion_token', token);
                }
            } catch (error) {
                if (database_id !== saved_database_id) {
                    await config.update('database_id', previous_id, target);
                }
                throw error;
            }
            void vscode.window.showInformationMessage('Notion 연결과 데이터베이스 속성을 확인했습니다.');
        } catch (error) {
            this.show_error('Notion 연결 실패', error);
        }
    }

    public async delete_token(): Promise<void> {
        try {
            await this.context.secrets.delete('notion_token');
            void vscode.window.showInformationMessage('Notion 토큰을 삭제했습니다.');
        } catch (error) {
            this.show_error('Notion 토큰 삭제 실패', error);
        }
    }

    public async upload_problem_from_editor(): Promise<void> {
        if (!this.config().get<boolean>('enableNotionFeature')) {
            void vscode.window.showWarningMessage('설정에서 Notion 백업 기능이 꺼져 있습니다.');
            return;
        }
        if (this.uploading) {
            void vscode.window.showInformationMessage('Notion 백업을 이미 진행 중입니다.');
            return;
        }

        const document = vscode.window.activeTextEditor?.document;
        if (!document || document.isUntitled) {
            void vscode.window.showWarningMessage('백준 풀이 파일을 먼저 열어주세요.');
            return;
        }

        const solution: Solution_backup = {
            file_name: path.basename(document.fileName),
            language: languages.get(path.extname(document.fileName).slice(1).toLowerCase()) ?? 'plain text',
            answer: document.getText(),
        };
        const problem = this.file_service.get_local_problem_info(document.uri.fsPath, solution.answer);
        if (!problem) {
            void vscode.window.showWarningMessage('baekjoon_문제번호 폴더에 있는 풀이 파일을 열어주세요.');
            return;
        }

        this.uploading = true;
        try {
            const token = await this.context.secrets.get('notion_token');
            const database_id = this.database_id(this.config());
            if (!token || !database_id) {
                const choice = await vscode.window.showWarningMessage('Notion 토큰과 데이터베이스 ID를 먼저 설정해 주세요.', 'Notion 연결');
                if (choice === 'Notion 연결') {
                    await this.configure();
                }
                return;
            }
            if (!this.config().get<boolean>('enableNotionFeature')) {
                return;
            }

            const connection = await this.connect(token, database_id);
            if (!connection) {
                return;
            }
            const { service, destination } = connection;
            const existing = await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: 'Notion에서 기존 백업을 확인하는 중…',
            }, async () => {
                const pages = await service.find_backups(destination, problem.problem_num);
                for (const page of pages) {
                    if (await service.has_solution(page, solution)) {
                        return { pages, duplicate: true };
                    }
                }
                return { pages, duplicate: false };
            });
            if (existing.duplicate) {
                void vscode.window.showInformationMessage('같은 풀이가 이미 Notion에 백업되어 있습니다.');
                return;
            }

            if (existing.pages.length) {
                const page = await this.select_backup(existing.pages);
                if (page) {
                    await vscode.window.withProgress({
                        location: vscode.ProgressLocation.Notification,
                        title: '기존 Notion 페이지에 풀이를 추가하는 중…',
                    }, async () => {
                        if (await this.can_write(token, database_id, destination)) {
                            await service.append_solution(page, solution);
                            void vscode.window.showInformationMessage('기존 Notion 페이지에 풀이를 추가했습니다.');
                        }
                    });
                }
                return;
            }

            const details = await this.get_backup_details(problem);
            if (details) {
                await vscode.window.withProgress({
                    location: vscode.ProgressLocation.Notification,
                    title: 'Notion에 풀이를 백업하는 중…',
                }, async () => {
                    if (await this.can_write(token, database_id, destination)) {
                        await service.create_backup(destination, details, solution);
                        void vscode.window.showInformationMessage(`백준 ${problem.problem_num}번 풀이를 Notion에 백업했습니다.`);
                    }
                });
            }
        } catch (error) {
            this.show_error('Notion 백업 실패', error);
        } finally {
            this.uploading = false;
        }
    }

    private async connect(token: string, database_id: string, choose_source = false): Promise<Connection | undefined> {
        const service = new Notion_service(token);
        const sources = await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Notion 데이터베이스를 확인하는 중…',
        }, () => service.get_data_sources(database_id));
        if (!sources.length) {
            throw new Error('이 데이터베이스에 저장할 수 있는 데이터 소스가 없습니다.');
        }

        const state_key = this.data_source_key(database_id);
        const saved_source = this.context.globalState.get<string>(state_key);
        const source = sources.length === 1 ? sources[0]
            : (choose_source ? undefined : sources.find(item => item.id === saved_source))
                ?? await vscode.window.showQuickPick(
                    sources.map(item => ({ label: item.name, id: item.id })),
                    { placeHolder: '풀이를 백업할 데이터 소스를 선택하세요.' },
                );
        if (!source) {
            return undefined;
        }

        const destination = await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Notion 속성 이름과 유형을 확인하는 중…',
        }, () => service.validate_destination(source.id));
        if (source.id !== saved_source) {
            await this.context.globalState.update(state_key, source.id);
        }
        return { service, destination };
    }

    private async select_backup(pages: Backup_page[]): Promise<Backup_page | undefined> {
        if (pages.length === 1) {
            return pages[0];
        }
        const item = await vscode.window.showQuickPick(pages.map(page => ({
            label: page.title || '제목 없음',
            description: new Date(page.created_time).toLocaleString(),
            page,
        })), { placeHolder: '같은 문제의 백업이 여러 개 있습니다. 새 풀이를 추가할 페이지를 선택하세요.' });
        return item?.page;
    }

    private async get_backup_details(problem: Local_problem_info): Promise<Backup_details | undefined> {
        const difficulty = await vscode.window.showQuickPick([
            { label: '⭐', description: '쉬움' },
            { label: '⭐⭐', description: '보통' },
            { label: '⭐⭐⭐', description: '어려움' },
        ], { placeHolder: '주관적인 난이도를 선택하세요.' });
        if (!difficulty) {
            return undefined;
        }

        const config = this.config();
        const known = new Set((config.get<string>('manageTags') ?? '').split(',').map(tag => tag.trim()).filter(Boolean));
        known.delete(custom_tag);
        const selected = await vscode.window.showQuickPick([...known, custom_tag], {
            canPickMany: true,
            placeHolder: '알고리즘 유형을 선택하세요. Space로 여러 개 선택할 수 있습니다.',
        });
        if (!selected) {
            return undefined;
        }

        const tags = selected.filter(tag => tag !== custom_tag);
        if (selected.includes(custom_tag)) {
            const input = (await vscode.window.showInputBox({
                prompt: '알고리즘 유형을 입력하세요.',
                validateInput: value => !value.trim() || value.includes(',') || value.trim() === custom_tag
                    ? '쉼표 없이 새 태그 이름을 입력해 주세요.'
                    : undefined,
            }))?.trim();
            if (!input) {
                return undefined;
            }
            if (!tags.includes(input)) {
                tags.push(input);
            }
            if (!known.has(input)) {
                known.add(input);
                await config.update('manageTags', [...known].join(', '), vscode.ConfigurationTarget.Global);
            }
        }
        if (tags.length > 100) {
            throw new Error('Notion에는 태그를 최대 100개까지 저장할 수 있습니다.');
        }
        return {
            problem_number: problem.problem_num,
            title: problem.title_ko,
            tier: problem.tier_label,
            difficulty: difficulty.label,
            tags,
        };
    }

    private async can_write(token: string, database_id: string, destination: Backup_destination): Promise<boolean> {
        const current_token = await this.context.secrets.get('notion_token');
        const config = this.config();
        if (!config.get<boolean>('enableNotionFeature')) {
            void vscode.window.showWarningMessage('Notion 백업 기능이 꺼져 있어 저장하지 않았습니다.');
            return false;
        }
        const current_source = this.context.globalState.get<string>(this.data_source_key(database_id));
        if (token !== current_token || database_id !== this.database_id(config) || current_source !== destination.data_source_id) {
            void vscode.window.showWarningMessage('Notion 연결 설정이 변경되었습니다. 백업을 다시 실행해 주세요.');
            return false;
        }
        return true;
    }

    private config(): vscode.WorkspaceConfiguration {
        return vscode.workspace.getConfiguration('baekjoon-manage');
    }

    private data_source_key(database_id: string): string {
        return `notion.dataSource.${database_id}`;
    }

    private database_id(config: vscode.WorkspaceConfiguration): string | undefined {
        return this.normalize_database_id(config.get<string>('database_id'));
    }

    private normalize_database_id(value: string | undefined): string | undefined {
        const id = value?.trim();
        if (id && /^(?:[\da-f]{32}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.test(id)) {
            return id.replace(/-/g, '').toLowerCase();
        }
        return undefined;
    }

    private show_error(context: string, error: unknown): void {
        this.logger.log(error, context);
        let detail = error instanceof Error ? error.message : '출력의 Baekjoon Manager 로그를 확인해 주세요.';
        if (isNotionClientError(error)) {
            switch (error.code) {
                case APIErrorCode.Unauthorized:
                    detail = 'Notion 연동 토큰을 확인해 주세요.';
                    break;
                case APIErrorCode.ObjectNotFound:
                    detail = '원본 데이터베이스에 이 연동이 연결되어 있는지, 입력한 ID가 데이터 소스 또는 데이터베이스 ID인지 확인해 주세요.';
                    break;
                case APIErrorCode.RestrictedResource:
                    detail = `Notion이 이 작업을 허용하지 않았습니다 (403). 연결 설정에서 콘텐츠 읽기 권한을 확인해 주세요. 풀이를 저장하려면 콘텐츠 삽입 권한도 필요합니다. Notion 응답: ${error.message}`;
                    break;
                case ClientErrorCode.RequestTimeout:
                    detail = 'Notion 응답이 늦어졌습니다. 백업의 저장 여부를 확인해 주세요.';
                    break;
            }
        }
        void vscode.window.showErrorMessage(`${context}: ${detail}`);
    }
}
