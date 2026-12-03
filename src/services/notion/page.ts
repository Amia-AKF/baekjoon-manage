export const expected_properties = {
    '문제 번호': { type: 'number', label: '숫자' },
    '공식 난이도': { type: 'select', label: '선택' },
    '주관 난이도': { type: 'select', label: '선택' },
    '태그': { type: 'multi_select', label: '다중 선택' },
} as const;

export interface Solution_backup {
    file_name: string;
    language: string;
    answer: string;
}

export interface Backup_details {
    problem_number: number;
    title: string;
    tier: string | null;
    difficulty: string;
    tags: string[];
}

interface Rich_text {
    type: 'text';
    text: { content: string };
}

export function get_title_property(properties: Record<string, { type: string }>): string {
    const title = Object.keys(properties).find(name => properties[name].type === 'title');
    const problems = Object.entries(expected_properties)
        .filter(([name, expected]) => properties[name]?.type !== expected.type)
        .map(([name, expected]) => properties[name]
            ? '「' + name + '」 속성을 ' + expected.label + ' 유형으로 바꿔 주세요.'
            : '「' + name + '」 속성을 ' + expected.label + ' 유형으로 추가해 주세요.');

    if (!title) {
        problems.unshift('제목 유형의 속성을 확인해 주세요.');
    }
    if (!title || problems.length) {
        throw new Error(problems.join(' '));
    }
    return title;
}

export function rich_text(text: string): Rich_text[] {
    const parts: Rich_text[] = [];
    let part = '';
    for (const character of text) {
        if (part.length + character.length > 2000) {
            parts.push({ type: 'text', text: { content: part } });
            part = '';
        }
        part += character;
    }
    if (part) {
        parts.push({ type: 'text', text: { content: part } });
    }
    return parts;
}

export function make_page_properties(details: Backup_details, title_property: string) {
    return {
        [title_property]: { title: rich_text(details.title) },
        '문제 번호': { number: details.problem_number },
        '공식 난이도': { select: details.tier === null ? null : { name: details.tier } },
        '주관 난이도': { select: { name: details.difficulty } },
        '태그': { multi_select: details.tags.map(name => ({ name })) },
    };
}

export function solution_label(file_name: string): string {
    return '풀이 · ' + file_name;
}

export function make_solution_block(solution: Solution_backup) {
    const parts = rich_text(solution.answer);
    const children = [];
    for (let start = 0; start < Math.max(1, parts.length); start += 100) {
        children.push({
            type: 'code',
            code: { rich_text: parts.slice(start, start + 100), language: solution.language },
        });
    }
    return {
        type: 'toggle',
        toggle: { rich_text: rich_text(solution_label(solution.file_name)), children },
    };
}
