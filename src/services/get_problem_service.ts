import axios, { type AxiosInstance } from 'axios';
import type { SecretStorage } from 'vscode';
import { Problem_info } from '../types/problem';
import { Logger } from '../logger/logger';

export const solved_ac_credentials_key = 'solvedAcCredentials';

interface Baekjoon_judge {
    id: string;
    prefix: string;
}

function is_record(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function records(value: unknown): Record<string, unknown>[] {
    return Array.isArray(value) ? value.filter(is_record) : [];
}

export class Problem_service {
    private baekjoon_judge?: Baekjoon_judge;

    constructor(private logger: Logger, private secrets: SecretStorage) {}

    public async fetch_problem_data(problem_number: number): Promise<Problem_info> {
        const problem: Problem_info = { problem_num: problem_number, title_ko: null, level: null };

        try {
            const saved = await this.secrets.get(solved_ac_credentials_key);
            const credentials: unknown = saved ? JSON.parse(saved) : null;
            if (!is_record(credentials) || typeof credentials.client_id !== 'string' || !credentials.client_id
                || typeof credentials.client_secret !== 'string' || !credentials.client_secret) {
                return problem;
            }

            const api = axios.create({
                baseURL: 'https://solved.ac/api/v4',
                headers: {
                    Accept: 'application/json',
                    'x-client-id': credentials.client_id,
                    'x-client-secret': credentials.client_secret,
                },
                signal: AbortSignal.timeout(5000),
                maxRedirects: 0,
                maxContentLength: 2 * 1024 * 1024,
            });
            const judge = await this.get_baekjoon_judge(api);
            const match = await this.find_solved_ac_problem(api, judge, problem_number);
            if (!match) {
                return problem;
            }

            const titles = records(match.titles).filter(item => typeof item.title === 'string' && item.title.trim());
            const localized_title = titles.find(item => item.language === 'ko')
                ?? titles.find(item => item.isOriginal === true)
                ?? titles[0];
            if (typeof localized_title?.title === 'string') {
                problem.title_ko = localized_title.title.trim();
            }
            if (typeof match.level === 'number' && Number.isInteger(match.level)
                && match.level >= 0 && match.level <= 30) {
                problem.level = match.level;
            }
        } catch (error) {
            this.log_lookup_failure(`백준 ${problem_number}번 solved.ac 조회 실패`, error);
        }

        return problem;
    }

    private async get_baekjoon_judge(api: AxiosInstance): Promise<Baekjoon_judge> {
        if (this.baekjoon_judge) {
            return this.baekjoon_judge;
        }

        const { data } = await api.get<unknown>('/judges');
        const judge = is_record(data) && records(data.judges).find(item =>
            typeof item.homepageUrl === 'string' && /^https?:\/\/(?:www\.)?acmicpc\.net(?::\d+)?(?:[/?#]|$)/i.test(item.homepageUrl),
        );
        if (!judge || typeof judge.id !== 'string' || !judge.id || typeof judge.prefix !== 'string') {
            throw new Error('solved.ac 채점 사이트 목록에서 백준을 찾을 수 없습니다.');
        }

        this.baekjoon_judge = { id: judge.id, prefix: judge.prefix };
        return this.baekjoon_judge;
    }

    private async find_solved_ac_problem(
        api: AxiosInstance, judge: Baekjoon_judge, problem_number: number,
    ): Promise<Record<string, unknown> | undefined> {
        const detail = await api.get<unknown>(`/problems/${problem_number}`, {
            validateStatus: status => status === 200 || status === 404,
        });
        if (detail.status === 200 && is_record(detail.data) && this.matches_baekjoon_problem(detail.data, judge, problem_number)) {
            return detail.data;
        }

        return undefined;
    }

    private matches_baekjoon_problem(problem: Record<string, unknown>, judge: Baekjoon_judge, problem_number: number): boolean {
        const expected_number = String(problem_number);
        return records(problem.judgeIds).some(entry => {
            if (entry.ojId !== judge.id || typeof entry.problemId !== 'string') {
                return false;
            }
            const id = entry.problemId;
            const judge_number = !/^\d+$/.test(id) && id.startsWith(judge.prefix) ? id.slice(judge.prefix.length) : id;
            return judge_number.replace(/^0+(?=\d)/, '') === expected_number;
        });
    }

    private log_lookup_failure(message: string, error: unknown): void {
        const status = axios.isAxiosError(error) ? error.response?.status : undefined;
        this.logger.log(status ? `HTTP ${status}` : '요청 또는 응답 처리에 실패했습니다.', message);
    }
}
