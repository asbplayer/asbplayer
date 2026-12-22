---
sidebar_position: 3
description: Syntax reference for custom Anki card field templates.
---

# Custom card field templates {#custom-card-field-templates}

Custom card fields can render their value from a template. The template is evaluated for each card and the result is written to the configured Anki field. Leave the template blank to fill the field manually. Values explicitly supplied for a templated field, such as by a `mine-subtitle` external command, override the rendered template for that card.

A custom field's template can be configured from **Settings -> Anki**:

- In the **custom field dialog**, after creating a new custom field.
- By clicking on the pencil icon in an existing custom field.

## Syntax {#syntax}

Templates use a restricted subset of [Handlebars](https://handlebarsjs.com/) syntax. A template is literal text with expressions in double braces.

```
Sentence: {{ card_sentence }}
```

- `{{ value }}` inserts a value.
- `{{ helper argument1 argument2 }}` calls a helper. Arguments are separated by spaces; there are no parentheses or commas around a helper call.
- `(helper argument1 argument2)` calls a helper where a value is expected, e.g. inside another helper call or an `if` condition.
- Text outside braces is written as-is.
- Unknown values, unknown helpers, and wrong argument counts are errors. Save is disabled until they are fixed.

Values and helper results are inserted as raw text without HTML escaping. Anki renders HTML in fields, so values that contain HTML, such as furigana, are rendered.

A `\{{` sequence writes a literal `{{`. Comments (`{{! ...}}` and `{{!-- ... --}}`) are ignored. Single braces and stray `}}` are ordinary text.

Arguments are values, quoted text, numbers, or booleans (`true`, `false`). Quoted text does not interpolate other values. Inside double quotes, `\"` produces a double quote; inside single quotes, `\'` produces a single quote. Other backslashes are literal, so `\n` is a backslash followed by `n`. Only the final rendered result is trimmed.

```
{{ replace card_sentence card_word "＿＿" }}
{{ format "%s — %s" card_word card_definition }}
{{ concat "with " card_word "." }}
```

### Conditionals {#conditionals}

Use a block to choose between two results.

```
{{#if (empty card_definition)}}
No definition
{{else}}
{{ card_definition }}
{{/if}}
```

`else` is optional and blocks can be nested. Chain conditions with `else if`. Each `else if` counts toward the block nesting depth.

```
{{#if (empty card_word)}}
No word
{{else if (empty card_definition)}}
No definition
{{else}}
Both present
{{/if}}
```

A condition is false only when it evaluates to `false` or the empty string. The text `false` is a non-empty string, so it is true. `0` is also true.

Helper arguments are evaluated before the helper runs, so `and` and `or` do not short-circuit.

A block tag that is alone on its line does not add a line break to the output. This keeps multi-line templates clean.

### Block helpers {#block-helpers}

Helpers that take exactly one argument can also be written as a block. The body renders first, then its result is passed as the only argument.

```
{{#trim}}
{{ card_sentence }}
{{/trim}}
```

`if` is a block of its own, not a helper. Block helpers take no inline arguments, and `else` is not allowed inside them.

### Formatting with `format` and `concat` {#formatting}

`format` builds text from a literal format string. Only `%s` (substitute the next value) and `%%` (a literal `%`) are supported. The number of `%s` placeholders must match the number of values after the format string.

```
{{ format "<b>%s</b>" card_word }}
{{ format "%s%%" card_word }}
```

`concat` joins any number of values, including zero.

```
{{ concat "with " card_word "." }}
```

### Unsupported Handlebars features {#unsupported}

The following are rejected when you try to save a template:

- Dot-separated paths (`card_word.length`), `this`, `../`, and `@data` variables such as `@root` and `@index`.
- Hash arguments (`{{ foo bar=1 }}`) and block parameters (`as |x|`).
- `each`, `with`, `lookup`, `log`, and `unless`.
- Partials, decorators, and raw blocks.
- Literal expressions on their own, such as `{{ 42 }}` or `{{ "text" }}`; use a helper such as `format` instead.
- Null and undefined literals.

Blocks can be nested up to 32 levels and expressions up to 64 levels.

## Values {#values}

| Value                   | Description                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------- |
| `card_word`             | The mined word.                                                                       |
| `card_definition`       | The definition in the dialog.                                                         |
| `card_sentence`         | The sentence text in the dialog.                                                      |
| `card_source`           | The subtitle file or video name and timestamp.                                        |
| `card_url`              | The URL the card was mined from, when available.                                      |
| `card_track1`           | Subtitles from track 1.                                                               |
| `card_track2`           | Subtitles from track 2.                                                               |
| `card_track3`           | Subtitles from track 3.                                                               |
| `subtitle_start_ms`     | Start of the mined subtitle, in milliseconds.                                         |
| `subtitle_end_ms`       | End of the mined subtitle, in milliseconds.                                           |
| `subtitle_duration_ms`  | Duration of the mined subtitle, in milliseconds.                                      |
| `subtitle_display_time` | Formatted start time of the mined subtitle.                                           |
| `media_file_name`       | The media file name, when available.                                                  |
| `anki_deck`             | The configured deck.                                                                  |
| `anki_note_type`        | The configured note type.                                                             |
| `word_reading`          | Reading of the mined word. Requires [annotations](../guides/annotation.md).           |
| `word_frequency`        | Frequency of the mined word. Requires [annotations](../guides/annotation.md).         |
| `word_status`           | Dictionary status of the mined word. Requires [annotations](../guides/annotation.md). |
| `word_gloss`            | Dictionary gloss of the mined word. Requires [annotations](../guides/annotation.md).  |
| `word_pitch_accent`     | Pitch accent of the mined word. Requires [annotations](../guides/annotation.md).      |
| `subtitle_furigana`     | The mined subtitle with furigana. Requires [annotations](../guides/annotation.md).    |

## Helpers {#helpers}

| Helper                                 | Description                                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `trim value`                           | Removes leading and trailing whitespace.                                                                                             |
| `strip_html value`                     | Removes HTML tags.                                                                                                                   |
| `replace value from to`                | Replaces every occurrence of `from`. An empty `from` returns the value unchanged.                                                    |
| `lower value`                          | Converts to lowercase.                                                                                                               |
| `format template ...values`            | Substitutes `%s` placeholders and `%%` in the literal `template` with the given values.                                              |
| `concat ...values`                     | Joins all values into one string.                                                                                                    |
| `empty value`                          | Returns `true` when the value is empty. Use with `{{#if}}`.                                                                          |
| `eq a b`                               | Returns `true` when both values have the same type and value.                                                                        |
| `ne a b`                               | Returns `true` when the values differ in type or value.                                                                              |
| `and a b`                              | Returns `true` when both values are true.                                                                                            |
| `or a b`                               | Returns `true` when either value is true.                                                                                            |
| `not value`                            | Returns `true` when the value is false or empty.                                                                                     |
| `surrounding_subtitle offset`          | The subtitle at an offset from the mined line. `0` is the mined line, `-1` the previous line, `1` the next. Empty when out of range. |
| `surrounding_subtitle_furigana offset` | Same as above, with furigana. Requires [annotations](../guides/annotation.md).                                                       |

Numbers passed as arguments are converted to text before the helper runs, so `eq card_word 0` compares against the text `0`. Booleans keep their type, so `eq true "true"` is `false`.

## Examples {#examples}

Write the sentence and definition on separate lines.

```
Sentence: {{ card_sentence }}
Definition: {{ card_definition }}
```

Blank out the mined word in the sentence.

```
{{ replace card_sentence card_word "＿＿" }}
```

Bold the mined word in the sentence.

```
{{ replace card_sentence card_word (format "<b>%s</b>" card_word) }}
```

Bold the target word in the sentence, rendering the sentence with its furigana if available.

```
{{#if subtitle_furigana}}
{{ replace subtitle_furigana card_word (format "<b>%s</b>" card_word) }}
{{else}}
{{ replace card_sentence card_word (format "<b>%s</b>" card_word) }}
{{/if}}
```

Show the lines around the mined subtitle.

```
{{ surrounding_subtitle -1 }}
{{ card_sentence }}
{{ surrounding_subtitle 1 }}
```

Join values that are not values from the template itself.

```
{{ concat "with " card_word "." }}
```
