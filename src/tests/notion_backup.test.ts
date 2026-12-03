import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { get_title_property, make_page_properties, make_solution_block, rich_text } from '../services/notion/page';

const properties = {
    '이름': { type: 'title' },
    '문제 번호': { type: 'number' },
    '공식 난이도': { type: 'select' },
    '주관 난이도': { type: 'select' },
    '태그': { type: 'multi_select' },
};

test('accepts a renamed title property and leaves unknown tiers empty', () => {
    const title_property = get_title_property(properties);
    assert.equal(title_property, '이름');
    const request = make_page_properties({
        problem_number: 1000, title: 'A+B', tier: null, difficulty: '⭐', tags: [],
    }, title_property);
    assert.deepEqual(request[title_property], { title: rich_text('A+B') });
    assert.deepEqual(request['공식 난이도'], { select: null });
});

test('identifies a property with an incompatible type', () => {
    assert.throws(() => get_title_property({ ...properties, '문제 번호': { type: 'rich_text' } }), /문제 번호.*숫자/);
});

test('does not split a character across the rich-text boundary', () => {
    const input = 'x'.repeat(1999) + '🙂';
    const parts = rich_text(input).map(item => item.text.content);
    assert.deepEqual(parts, ['x'.repeat(1999), '🙂']);
});

test('preserves every character when the code spans multiple blocks', () => {
    const answer = 'x'.repeat(200_001);
    const { children } = make_solution_block({ file_name: 'solution1.py', language: 'python', answer }).toggle;
    assert.deepEqual(children.map(block => block.code.rich_text.length), [100, 1]);
    assert.equal(children.flatMap(block => block.code.rich_text.map(item => item.text.content)).join(''), answer);
});
