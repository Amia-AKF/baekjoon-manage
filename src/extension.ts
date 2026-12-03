import * as vscode from 'vscode';
import { Logger } from './logger/logger';
import { Problem_manager } from './manager/problem_manager';
import { Notion_manager } from './manager/notion_manger';
import { File_service } from './services/file_service';
import { Problem_service, solved_ac_credentials_key } from './services/get_problem_service';

export function activate(context: vscode.ExtensionContext): void {
    const logger = new Logger();
    const file_service = new File_service();
    const problem_manager = new Problem_manager(logger, file_service, new Problem_service(logger, context.secrets));
    const notion_manager = new Notion_manager(logger, context, file_service);

    context.subscriptions.push(logger);
    for (const type of ['cpp', 'py', 'java', 'js']) {
        context.subscriptions.push(vscode.commands.registerCommand(
            `extension.createBaekjoonTemplate.${type}`,
            () => problem_manager.create_vsfile(type),
        ));
    }

    context.subscriptions.push(
        vscode.commands.registerCommand('extension.configureSolvedAc', () => configure_solved_ac(context.secrets, logger)),
        vscode.commands.registerCommand('extension.createNotionFromEditor', () => notion_manager.upload_problem_from_editor()),
        vscode.commands.registerCommand('extension.connectNotion', () => notion_manager.configure()),
        vscode.commands.registerCommand('extension.delNotionToken', () => notion_manager.delete_token()),
        vscode.commands.registerCommand('extension.changeNotionToken', () => notion_manager.configure('token')),
        vscode.commands.registerCommand('extension.changeNotionDatabaseID', () => notion_manager.configure('database')),
    );
}

async function configure_solved_ac(secrets: vscode.SecretStorage, logger: Logger): Promise<void> {
    try {
        if (await secrets.get(solved_ac_credentials_key)) {
            const choice = await vscode.window.showQuickPick(['인증 정보 변경', '인증 정보 삭제']);
            if (!choice) {
                return;
            }
            if (choice === '인증 정보 삭제') {
                await secrets.delete(solved_ac_credentials_key);
                void vscode.window.showInformationMessage('저장된 solved.ac 인증 정보를 삭제했습니다.');
                return;
            }
        }

        const client_id = (await vscode.window.showInputBox({
            prompt: 'solved.ac 개발자 콘솔의 클라이언트 ID를 입력하세요.',
            ignoreFocusOut: true,
        }))?.trim();
        if (!client_id) {
            return;
        }
        const client_secret = (await vscode.window.showInputBox({
            prompt: 'solved.ac 개발자 콘솔의 클라이언트 시크릿을 입력하세요.',
            password: true,
            ignoreFocusOut: true,
        }))?.trim();
        if (!client_secret) {
            return;
        }

        await secrets.store(solved_ac_credentials_key, JSON.stringify({ client_id, client_secret }));
        void vscode.window.showInformationMessage('solved.ac 인증 정보를 저장했습니다.');
    } catch {
        logger.log('VS Code 비밀 저장소에 접근하지 못했습니다.', 'solved.ac 인증 정보 설정 실패');
        void vscode.window.showErrorMessage('solved.ac 인증 정보를 처리하지 못했습니다.');
    }
}
