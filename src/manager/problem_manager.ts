import * as vscode from 'vscode';
import * as path from 'path';
import { Problem_service } from '../services/get_problem_service';
import { File_service } from '../services/file_service';
import { Logger } from '../logger/logger';

export class Problem_manager {
    private readonly pending = new Set<string>();

    constructor(private logger: Logger, private file_service: File_service, private problem_service: Problem_service) {}

    public async create_vsfile(type: string): Promise<void> {
        const folders = vscode.workspace.workspaceFolders;
        if (!folders?.length) {
            void vscode.window.showErrorMessage('작업 폴더를 먼저 열어주세요.');
            return;
        }
        const workspace_folder = folders.length === 1 ? folders[0] : await vscode.window.showWorkspaceFolderPick({
            placeHolder: '백준 풀이를 찾거나 저장할 작업 폴더를 선택하세요.',
        });
        if (!workspace_folder) {
            return;
        }

        const input = await vscode.window.showInputBox({
            prompt: '백준 문제 번호를 입력하세요',
            placeHolder: '1000',
        });
        if (!input) {
            return;
        }

        const problem_number = Number(input.trim());
        if (!/^\d+$/.test(input.trim()) || !Number.isSafeInteger(problem_number) || problem_number < 1000) {
            void vscode.window.showErrorMessage('1000 이상인 정수를 입력해 주세요.');
            return;
        }

        const root_path = workspace_folder.uri.fsPath;
        const key = path.join(root_path, `baekjoon_${problem_number}`);
        if (this.pending.has(key)) {
            void vscode.window.showInformationMessage(`백준 ${problem_number}번을 이미 처리하고 있습니다.`);
            return;
        }

        this.pending.add(key);
        try {
            const existing_folders = await this.file_service.find_problem_folders(root_path, String(problem_number));
            if (existing_folders.length > 0) {
                await this.handle_existing_problem(root_path, existing_folders, problem_number, type);
                return;
            }

            const problem_info = await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: '백준 문제 정보 가져오는 중...',
                cancellable: false,
            }, () => this.problem_service.fetch_problem_data(problem_number));

            await this.file_service.create_problem_file(root_path, problem_info, type);
        } catch (error) {
            this.logger.log(error, `백준 ${problem_number}번 풀이 파일 처리 실패`);
            void vscode.window.showErrorMessage('풀이 파일을 처리하지 못했습니다. 출력의 Baekjoon Manager 로그를 확인해 주세요.');
        } finally {
            this.pending.delete(key);
        }
    }

    private async handle_existing_problem(root_path: string, folders: string[], problem_number: number, type: string): Promise<void> {
        let problem_path = folders[0];
        if (folders.length > 1) {
            const selected = await vscode.window.showQuickPick(
                folders.map(folder => ({ label: path.relative(root_path, folder), folder })),
                { placeHolder: '같은 문제 번호의 폴더가 여러 개 있습니다. 사용할 폴더를 선택하세요.' },
            );
            if (!selected) {
                return;
            }
            problem_path = selected.folder;
        }

        const choice = await vscode.window.showWarningMessage(
            `백준 ${problem_number}번 문제 폴더가 있습니다.`,
            '열기', '한번 더 풀기', '취소',
        );
        if (choice === '열기') {
            await this.file_service.show_problem_file(problem_path);
        } else if (choice === '한번 더 풀기') {
            await this.file_service.create_retry_file(problem_path, problem_number, type);
        }
    }
}
