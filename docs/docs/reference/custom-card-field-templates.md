---
sidebar_position: 3
description: Syntax reference for custom Anki card field templates.
---

# Custom card field templates {#custom-card-field-templates}

Custom card fields can render their value from a template. The template is evaluated for each card and the result is written to the configured Anki field. Leave the template blank to fill the field manually.

A custom field's template can be configured from **Settings -> Anki**:

- In the **custom field dialog**, after creating a new custom field.
- By clicking on the pencil icon in an existing custom field.

## Syntax {#syntax}

A template is literal text with expressions in double braces.

```
Sentence: {{ card_sentence }}
```

The syntax resembles Handlebars, but it is not Handlebars. It is deliberately small. There are no loops, variables, partials, or operators. An expression is either a value or a function call.

- `{{ value }}` inserts a value.
- `{{ function(arguments) }}` inserts the function result.
- Text outside braces is written as-is.
- Braces cannot be escaped. A literal `{{` is not supported.
- String interpolation inside of an expression is supported with more double braces e.g. `{{ function("string interpolated with a value: {{ value }}") }}`.
- Unknown values, unknown functions, and wrong argument counts are errors. Save is disabled until they are fixed.

Values are inserted as text. Anki renders HTML in fields, so a value that contains HTML, such as furigana, is rendered.

Function arguments are values or text in double quotes. In text in double quotes, `\n`, `\t`, and `\r` are a newline, a tab, and a carriage return. `\"` and `\\` produce a double quote and a backslash. Only the final result is trimmed.

### Conditionals {#conditionals}

Use a block to choose between two results.

```
{{#if empty(card_definition)}}
No definition
{{else}}
{{ card_definition }}
{{/if}}
```

`else` is optional and blocks can be nested. Chain conditions with `else if`. Each `else if` counts toward the block nesting depth.

```
{{#if empty(card_word)}}
No word
{{else if empty(card_definition)}}
No definition
{{else}}
Both present
{{/if}}
```

A condition is false only when it evaluates to `false` or the empty string. The text `false` is a non-empty string, so it is true. `0` is also true.

Function arguments are evaluated before the function runs, so `and` and `or` do not short-circuit.

A block tag that is alone on its line does not add a line break to the output. This keeps multi-line templates clean.

### Block functions {#block-functions}

Any function that takes exactly one argument can also be written as a block. The body renders first, then its result is passed as the only argument.

```
{{#trim}}
{{ card_sentence }}
{{/trim}}
```

`if` is a block of its own, not a function. Block functions take no inline arguments, and `else` is not allowed inside them.

## Values {#values}

| Value | Description |
| --- | --- |
| `card_word` | The mined word. |
| `card_definition` | The definition in the dialog. |
| `card_sentence` | The sentence text in the dialog. |
| `card_source` | The subtitle file or video name and timestamp. |
| `card_url` | The URL the card was mined from, when available. |
| `card_track1` | Subtitles from track 1. |
| `card_track2` | Subtitles from track 2. |
| `card_track3` | Subtitles from track 3. |
| `subtitle_start_ms` | Start of the mined subtitle, in milliseconds. |
| `subtitle_end_ms` | End of the mined subtitle, in milliseconds. |
| `subtitle_duration_ms` | Duration of the mined subtitle, in milliseconds. |
| `subtitle_display_time` | Formatted start time of the mined subtitle. |
| `media_file_name` | The media file name, when available. |
| `subtitle_file_name` | The subtitle file name. |
| `anki_deck` | The configured deck. |
| `anki_note_type` | The configured note type. |
| `word_reading` | Reading of the mined word. Requires [annotations](../guides/annotation.md). |
| `word_frequency` | Frequency of the mined word. Requires [annotations](../guides/annotation.md). |
| `word_status` | Dictionary status of the mined word. Requires [annotations](../guides/annotation.md). |
| `word_gloss` | Dictionary gloss of the mined word. Requires [annotations](../guides/annotation.md). |
| `word_pitch_accent` | Pitch accent of the mined word. Requires [annotations](../guides/annotation.md). |
| `subtitle_furigana` | The mined subtitle with furigana. Requires [annotations](../guides/annotation.md). |

## Functions {#functions}

| Function | Description |
| --- | --- |
| `trim(value)` | Removes leading and trailing whitespace. |
| `strip_html(value)` | Removes HTML tags. |
| `replace(value, from, to)` | Replaces every occurrence of `from`. An empty `from` returns the value unchanged. |
| `lower(value)` | Converts to lowercase. |
| `empty(value)` | Returns `true` when the value is empty. Use with `{{#if}}`. |
| `eq(a, b)` | Returns `true` when both values have the same type and value. |
| `ne(a, b)` | Returns `true` when the values differ in type or value. |
| `and(a, b)` | Returns `true` when both values are true. |
| `or(a, b)` | Returns `true` when either value is true. |
| `not(value)` | Returns `true` when the value is false or empty. |
| `surrounding_subtitle(offset)` | The subtitle at an offset from the mined line. `0` is the mined line, `-1` the previous line, `1` the next. Empty when out of range. |
| `surrounding_subtitle_furigana(offset)` | Same as above, with furigana. Requires [annotations](../guides/annotation.md). |

## Examples {#examples}

Write the sentence and definition on separate lines.

```
Sentence: {{ card_sentence }}
Definition: {{ card_definition }}
```

Blank out the mined word in the sentence.

```
{{ replace(card_sentence, card_word, "＿＿") }}
```

Bold the mined word in the sentence.

```
{{ replace(card_sentence, card_word, "<b>{{ card_word }}</b>") }}
```

Bold the target word in the sentence, rendering the sentence with its furigana if available.

```
{{ #if subtitle_furigana }}
{{ replace(subtitle_furigana, card_word, "<b>{{card_word}}</b>") }}
{{ else }}
{{ replace(card_sentence, card_word, "<b>{{card_word}}</b>") }}
{{ /if }}
```

Show the lines around the mined subtitle.

```
{{ surrounding_subtitle(-1) }}
{{ card_sentence }}
{{ surrounding_subtitle(1) }}
```
