import { APIErrorCode, Client, isNotionClientError } from '@notionhq/client';
import { Backup_details, get_title_property, make_page_properties, make_solution_block, rich_text, Solution_backup, solution_label } from './page';

interface Data_source {
    id: string;
    name: string;
}

interface Read_text {
    plain_text: string;
}

interface Search_source {
    object: string;
    id: string;
    parent?: { database_id?: string };
    title?: Read_text[];
}

function is_id_lookup_error(error: unknown): boolean {
    return isNotionClientError(error) && (error.code === APIErrorCode.ObjectNotFound
        || error.code === APIErrorCode.ValidationError || error.code === APIErrorCode.RestrictedResource);
}

interface Page_response {
    object: 'page';
    id: string;
    created_time: string;
    properties: Record<string, { title?: Read_text[] }>;
}

interface Block_response {
    id: string;
    heading_2?: { rich_text: Read_text[] };
    code?: { rich_text: Read_text[]; language: string };
    toggle?: { rich_text: Read_text[] };
}

interface List_response<T> {
    results: T[];
    next_cursor: string | null;
}

export interface Backup_destination {
    data_source_id: string;
    title_property: string;
}

export interface Backup_page {
    id: string;
    title: string;
    created_time: string;
}

export class Notion_service {
    private readonly notion: Client;

    constructor(token: string) {
        this.notion = new Client({
            auth: token,
            notionVersion: '2025-09-03',
            timeoutMs: 10000,
        });
    }

    public async get_data_sources(database_id: string): Promise<Data_source[]> {
        const expected_id = database_id.replace(/-/g, '').toLowerCase();
        let response: { data_sources?: Data_source[]; title?: Read_text[] } | undefined;
        try {
            response = await this.notion.request({ path: `databases/${database_id}`, method: 'get' });
        } catch (error) {
            if (!is_id_lookup_error(error)) {
                throw error;
            }
        }
        if (Array.isArray(response?.data_sources)) {
            if (!response.data_sources.every(source => source && typeof source.id === 'string' && typeof source.name === 'string')) {
                throw new Error('Notion 데이터 소스 목록에서 ID 또는 이름을 읽을 수 없습니다.');
            }
            return response.data_sources;
        }

        // The configured ID may identify the data source itself.
        try {
            const source = await this.notion.request<Search_source>({ path: `data_sources/${database_id}`, method: 'get' });
            if (source?.object === 'data_source' && source.id?.replace(/-/g, '').toLowerCase() === expected_id) {
                return [{ id: source.id, name: this.read_text(source.title ?? []) || source.id }];
            }
        } catch (error) {
            if (!is_id_lookup_error(error) || !response) {
                throw error;
            }
        }
        if (!response) {
            throw new Error('입력한 ID로 Notion 데이터베이스나 데이터 소스를 확인할 수 없습니다.');
        }

        // If the database response omits its sources, recover only sources owned by this database.
        const query = Array.isArray(response?.title) ? this.read_text(response.title) : '';
        const sources: Data_source[] = [];
        let cursor: string | null = null;
        do {
            const page: List_response<Search_source> = await this.notion.request({
                path: 'search',
                method: 'post',
                body: {
                    filter: { property: 'object', value: 'data_source' },
                    ...(query ? { query } : {}),
                    ...(cursor ? { start_cursor: cursor } : {}),
                },
            });
            if (!Array.isArray(page?.results)) {
                throw new Error('Notion 데이터 소스 검색 결과를 읽을 수 없습니다.');
            }
            for (const item of page.results) {
                if (item.object === 'data_source' && typeof item.id === 'string'
                    && item.parent?.database_id?.replace(/-/g, '').toLowerCase() === expected_id) {
                    sources.push({ id: item.id, name: this.read_text(item.title ?? []) || item.id });
                }
            }
            cursor = page.next_cursor;
        } while (cursor);
        if (!sources.length) {
            throw new Error('저장할 데이터 소스를 찾지 못했습니다. 원본 데이터베이스를 연동에 공유하고, 데이터 소스 관리에서 복사한 데이터 소스 ID로 연결해 주세요.');
        }
        return sources;
    }

    public async validate_destination(data_source_id: string): Promise<Backup_destination> {
        type Properties = Record<string, { type: string }>;
        const source = await this.notion.request<{ object: string; properties?: Properties; title?: Read_text[] }>({
            path: `data_sources/${data_source_id}`,
            method: 'get',
        });
        if (source.object !== 'data_source') {
            throw new Error('데이터 소스 정보를 확인할 수 없습니다. Notion에서 데이터 소스 ID를 확인해 주세요.');
        }
        const name = this.read_text(source.title ?? []) || '이름 없는 데이터 소스';
        let properties = source.properties;
        if (!properties || !Object.values(properties).some(property => property?.type === 'title')) {
            // A page in this source also identifies its column names and types.
            const page = await this.notion.request<{ results: {
                object: string;
                parent?: { data_source_id?: string };
                properties?: Properties;
            }[] }>({
                path: `data_sources/${data_source_id}/query`,
                method: 'post',
                body: { page_size: 1, result_type: 'page' },
            });
            const row = page.results?.[0];
            if (row?.object === 'page' && row.parent?.data_source_id?.replace(/-/g, '').toLowerCase() === data_source_id.replace(/-/g, '').toLowerCase()
                && row.properties && Object.values(row.properties).some(property => property?.type === 'title')) {
                properties = row.properties;
            } else {
                throw new Error(`「${name}」의 열 구성을 확인하지 못했습니다. 원본 표에 연동이 연결되어 있고 콘텐츠 읽기 권한이 있는지 확인해 주세요.`);
            }
        }
        try {
            return { data_source_id, title_property: get_title_property(properties) };
        } catch (error) {
            if (!(error instanceof Error)) {
                throw error;
            }
            const columns = Object.entries(properties).map(([key, property]) => `${key} (${property.type})`);
            throw new Error(`「${name}」에서 읽은 열: ${columns.join(', ')}. ${error.message}`);
        }
    }

    public async find_backups(destination: Backup_destination, problem_number: number): Promise<Backup_page[]> {
        const pages: Backup_page[] = [];
        let cursor: string | null = null;
        do {
            const response: List_response<Page_response | { object: 'data_source' }> = await this.notion.request({
                path: `data_sources/${destination.data_source_id}/query`,
                method: 'post',
                body: {
                    filter: { property: '문제 번호', number: { equals: problem_number } },
                    sorts: [{ timestamp: 'created_time', direction: 'descending' }],
                    ...(cursor ? { start_cursor: cursor } : {}),
                },
            });
            for (const page of response.results) {
                if (page.object === 'page') {
                    pages.push({
                        id: page.id,
                        title: this.read_text(page.properties[destination.title_property]?.title ?? []),
                        created_time: page.created_time,
                    });
                }
            }
            cursor = response.next_cursor;
        } while (cursor);
        return pages;
    }

    public async has_solution(page: Backup_page, solution: Solution_backup): Promise<boolean> {
        const blocks = await this.list_blocks(page.id);
        const expected = solution.answer.replace(/\r\n/g, '\n');
        for (const block of blocks) {
            if (block.toggle && this.read_text(block.toggle.rich_text) === solution_label(solution.file_name)) {
                const children = await this.list_blocks(block.id);
                if (this.matches_code(children, solution.language, expected)) {
                    return true;
                }
            }
        }

        // Backups from older versions put code directly under this heading.
        const old_heading = blocks.findIndex(block =>
            block.heading_2 && this.read_text(block.heading_2.rich_text).trim() === '풀이 코드',
        );
        if (old_heading < 0) {
            return false;
        }
        const old_code = [];
        for (const block of blocks.slice(old_heading + 1)) {
            if (!block.code) {
                break;
            }
            old_code.push(block);
        }
        return this.matches_code(old_code, solution.language, expected);
    }

    public async create_backup(destination: Backup_destination, details: Backup_details, solution: Solution_backup): Promise<void> {
        const summary = [
            `문제 번호: ${details.problem_number}`,
            `문제 제목: ${details.title}`,
            `난이도: ${details.tier ?? '미확인'}, ${details.difficulty}`,
            `유형: ${details.tags.join(', ')}`,
        ].join('\n');
        await this.write('pages', 'post', {
            parent: { type: 'data_source_id', data_source_id: destination.data_source_id },
            properties: make_page_properties(details, destination.title_property),
            children: [
                { type: 'heading_3', heading_3: { rich_text: rich_text(summary) } },
                { type: 'heading_2', heading_2: { rich_text: rich_text('해결 아이디어') } },
                { type: 'paragraph', paragraph: { rich_text: [] } },
                { type: 'heading_2', heading_2: { rich_text: rich_text('풀이 코드') } },
                make_solution_block(solution),
            ],
        });
    }

    public async append_solution(page: Backup_page, solution: Solution_backup): Promise<void> {
        await this.write(`blocks/${page.id}/children`, 'patch', { children: [make_solution_block(solution)] });
    }

    private matches_code(blocks: Block_response[], language: string, expected: string): boolean {
        if (!blocks.length || blocks.some(block => block.code?.language !== language)) {
            return false;
        }
        const content = blocks.map(block => this.read_text(block.code?.rich_text ?? [])).join('');
        return content.replace(/\r\n/g, '\n') === expected;
    }

    private async list_blocks(block_id: string): Promise<Block_response[]> {
        const blocks: Block_response[] = [];
        let cursor: string | null = null;
        do {
            const response: List_response<Block_response> = await this.notion.request({
                path: `blocks/${block_id}/children`,
                method: 'get',
                query: cursor ? { start_cursor: cursor } : undefined,
            });
            blocks.push(...response.results);
            cursor = response.next_cursor;
        } while (cursor);
        return blocks;
    }

    private read_text(items: Read_text[]): string {
        return items.map(item => item.plain_text).join('');
    }

    private async write(path: string, method: 'post' | 'patch', body: Record<string, unknown>): Promise<void> {
        if (Buffer.byteLength(JSON.stringify(body), 'utf8') > 500_000) {
            throw new Error('Notion 백업 요청이 500 KB를 넘었습니다. 풀이를 나누어 백업해 주세요.');
        }
        await this.notion.request({ path, method, body });
    }
}
