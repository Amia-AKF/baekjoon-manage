import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { Local_problem_info, Problem_info } from '../types/problem';

const tier_map: Record<string, number[]> = {
    Bronze: [1, 2, 3, 4, 5],
    Silver: [6, 7, 8, 9, 10],
    Gold: [11, 12, 13, 14, 15],
    Platinum: [16, 17, 18, 19, 20],
    Diamond: [21, 22, 23, 24, 25],
    Ruby: [26, 27, 28, 29, 30],
};
const solution_name = /^solution(\d+)\.[^.]+$/i;
const legacy_solution_name = /^main(?:\d+)?\.[^.]+$/i;
const unclassified_folder = 'Unclassified';

export class File_service {
    public get_tier(level: number): string {
        for (const [name, range] of Object.entries(tier_map)) {
            if (range.includes(level)) {
                return name;
            }
        }
        return 'Unrated';
    }

    public get_tier_num(level: number): string {
        const ranks = ['1', '5', '4', '3', '2'];
        return ranks[level % 5];
    }

    public get_local_problem_info(file_path: string, content: string): Local_problem_info | undefined {
        const problem_path = path.dirname(file_path);
        const folder_name = path.basename(problem_path);
        const number_match = folder_name.match(/^baekjoon_(\d+)$/);
        const problem_number = Number(number_match?.[1]);
        if (!Number.isSafeInteger(problem_number) || problem_number < 1000) {
            return undefined;
        }

        const rank_path = path.dirname(problem_path);
        const rank = path.basename(rank_path);
        const tier = path.basename(path.dirname(rank_path));
        let tier_label: string | null = null;
        if (rank === 'Unrated') {
            tier_label = 'Unrated';
        } else if (Object.hasOwn(tier_map, tier) && /^[1-5]$/.test(rank)) {
            tier_label = `${tier}${rank}`;
        }

        return {
            problem_num: problem_number,
            title_ko: this.get_solution_title(problem_number, content) ?? `백준 ${problem_number}번`,
            tier_label,
        };
    }

    public async find_problem_folders(root_path: string, problem_number: string): Promise<string[]> {
        const folder_name = `baekjoon_${problem_number}`;
        const parent_paths = [root_path, path.join(root_path, unclassified_folder)];
        for (const tier of [...Object.keys(tier_map), 'Unrated']) {
            const tier_path = path.join(root_path, tier);
            parent_paths.push(tier_path);
            for (const rank of ['1', '2', '3', '4', '5']) {
                parent_paths.push(path.join(tier_path, rank));
            }
        }

        const candidates = await Promise.all(parent_paths.map(async parent_path => {
            const problem_path = path.join(parent_path, folder_name);
            try {
                const entry = await fs.promises.lstat(problem_path);
                return entry.isDirectory() ? problem_path : undefined;
            } catch (error) {
                const code = (error as NodeJS.ErrnoException).code;
                if (code === 'ENOENT' || code === 'ENOTDIR') {
                    return undefined;
                }
                throw error;
            }
        }));
        return candidates.filter((candidate): candidate is string => candidate !== undefined);
    }

    public async show_problem_file(problem_path: string): Promise<void> {
        const files = await this.list_solution_files(problem_path);
        const first_solution = this.get_first_solution(files);
        if (!first_solution) {
            void vscode.window.showWarningMessage('이 폴더에 열 수 있는 풀이 파일이 없습니다.');
            return;
        }

        const document = await vscode.workspace.openTextDocument(path.join(problem_path, first_solution));
        await vscode.window.showTextDocument(document);
    }

    public async create_problem_file(root_path: string, problem_info: Problem_info, extension: string): Promise<void> {
        const { level, problem_num, title_ko } = problem_info;
        let rank_path = path.join(root_path, unclassified_folder);
        if (level !== null) {
            const tier_path = path.join(root_path, this.get_tier(level));
            rank_path = level === 0 ? tier_path : path.join(tier_path, this.get_tier_num(level));
        }
        const problem_path = path.join(rank_path, `baekjoon_${problem_num}`);

        await fs.promises.mkdir(rank_path, { recursive: true });
        await fs.promises.mkdir(problem_path);
        await this.write_solution(problem_path, problem_num, title_ko ?? undefined, extension, 1);
    }

    public async create_retry_file(problem_path: string, problem_number: number, extension: string): Promise<void> {
        const files = await this.list_solution_files(problem_path);
        const first_solution = this.get_first_solution(files);
        let title: string | undefined;
        if (first_solution) {
            const content = await fs.promises.readFile(path.join(problem_path, first_solution), 'utf8');
            title = this.get_solution_title(problem_number, content);
        }

        let largest_index = 0;
        for (const file of files) {
            const match = file.match(solution_name);
            if (match) {
                const index = Number(match[1]);
                if (Number.isSafeInteger(index)) {
                    largest_index = Math.max(largest_index, index);
                }
            }
        }

        await this.write_solution(problem_path, problem_number, title, extension, largest_index + 1);
    }

    private get_solution_title(problem_number: number, content: string): string | undefined {
        const header = content.split(/\r?\n/, 6).join('\n');
        const title_line = new RegExp(`^[ \t]*[#*][ \t]*백준 ${problem_number}번[ \t]*:[ \t]*([^\n]+)`, 'm');
        const title = header.match(title_line)?.[1].trim();
        return title || undefined;
    }

    private async list_solution_files(problem_path: string): Promise<string[]> {
        const entries = await fs.promises.readdir(problem_path, { withFileTypes: true });
        return entries
            .filter(entry => entry.isFile() && (solution_name.test(entry.name) || legacy_solution_name.test(entry.name)))
            .map(entry => entry.name)
            .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
    }

    private get_first_solution(files: string[]): string | undefined {
        return files.find(file => /^solution1\./i.test(file)) ?? files[0];
    }

    private async write_solution(problem_path: string, problem_number: number, title: string | undefined, extension: string, first_index: number): Promise<void> {
        let clean_title = title?.replace(/[\r\n]+/g, ' ').replace(/\*\//g, '* /');
        if (extension === 'java') {
            // Java interprets Unicode escapes before processing comments.
            clean_title = clean_title?.replace(/\\(?=u)/g, '＼');
        }
        const heading = clean_title ? `백준 ${problem_number}번 : ${clean_title}` : `백준 ${problem_number}번`;
        const link = `문제 주소 : https://www.acmicpc.net/problem/${problem_number}`;
        const content = extension === 'py'
            ? `#\n# ${heading}\n#\n# ${link}\n#\n\n`
            : `/*\n * ${heading}\n *\n * ${link}\n */\n\n`;

        for (let index = first_index; Number.isSafeInteger(index); index++) {
            const file_path = path.join(problem_path, `solution${index}.${extension}`);
            try {
                await fs.promises.writeFile(file_path, content, { encoding: 'utf8', flag: 'wx' });
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
                    continue;
                }
                throw error;
            }

            const document = await vscode.workspace.openTextDocument(file_path);
            await vscode.window.showTextDocument(document);
            void vscode.window.showInformationMessage(`백준 ${problem_number}번 풀이 파일을 만들었습니다.`);
            return;
        }
        throw new Error('새 풀이 파일의 번호를 정할 수 없습니다.');
    }
}
