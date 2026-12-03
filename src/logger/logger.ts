import * as vscode from 'vscode';

export class Logger implements vscode.Disposable {
    private readonly output = vscode.window.createOutputChannel('Baekjoon Manager', { log: true });

    public log(error: unknown, additional_info: string = ''): void {
        const details = error instanceof Error
            ? error.stack ?? error.message
            : typeof error === 'string' ? error : '알 수 없는 오류';

        this.output.error(additional_info ? `${additional_info}\n${details}` : details);
    }

    public dispose(): void {
        this.output.dispose();
    }
}
