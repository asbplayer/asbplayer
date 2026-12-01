import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkStructure } from './check-docs-i18n.ts';

const english = [
    '# Title {#title}',
    '',
    '```javascript',
    '{',
    '    // Explains the limit',
    '    "limit": 10',
    '}',
    '```',
    '',
    'See [the guide](./guide.md).',
    '',
].join('\n');

test('allows translating comment text, rejects changing code', () => {
    assert.deepEqual(
        checkStructure('de/x.md', english, english.replace('// Explains the limit', '// Erklärt das Limit')),
        []
    );
    assert.match(
        checkStructure('de/x.md', english, english.replace('"limit": 10', '"limit": 20')).join('\n'),
        /fenced code block differs/
    );
    assert.match(
        checkStructure('de/x.md', english, english.replace('"limit"', '"Grenze"')).join('\n'),
        /fenced code block differs/
    );
});

test('rejects dropped or wrapped comment lines', () => {
    assert.match(
        checkStructure('de/x.md', english, english.replace('    // Explains the limit\n', '')).join('\n'),
        /fenced code block differs/
    );
    assert.match(
        checkStructure(
            'de/x.md',
            english,
            english.replace('    // Explains the limit', '    // Erklärt\n    // das Limit')
        ).join('\n'),
        /fenced code block differs/
    );
});

test('keeps URLs and hash fragments outside comments immutable', () => {
    const source = ['```', '# Port', 'ANKI_CONNECT_URL=http://127.0.0.1:8765', '```', ''].join('\n');
    const translated = source.replace('# Port', '# Port, auf dem der Proxy lauscht');
    assert.deepEqual(checkStructure('de/x.md', source, translated), []);
    assert.match(
        checkStructure('de/x.md', source, translated.replace('127.0.0.1', '0.0.0.0')).join('\n'),
        /fenced code block differs/
    );
    assert.match(
        checkStructure('de/x.md', source, translated.replace('//127.0.0.1', '//localhost')).join('\n'),
        /fenced code block differs/
    );
});

test('checks code blocks nested under a list item', () => {
    const source = ['1. Step', '', '    ```javascript', '    // Explains the value', '    "a": 1', '    ```', ''].join(
        '\n'
    );
    assert.deepEqual(
        checkStructure('de/x.md', source, source.replace('// Explains the value', '// Erklärt den Wert')),
        []
    );
    assert.match(
        checkStructure('de/x.md', source, source.replace('"a": 1', '"a": 2')).join('\n'),
        /fenced code block differs/
    );
});
