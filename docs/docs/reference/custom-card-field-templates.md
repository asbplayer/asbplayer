---
sidebar_position: 3
description: Syntax reference for custom Anki card field templates.
---

# Custom card field templates {#custom-card-field-templates}

Custom card fields can render their value from a template. The template is evaluated for each card and the result is written to the configured Anki field. Leave the template blank to fill the field manually.

Configure templates from **Settings → Anki → Custom card fields** with the pencil icon next to the field.

## Syntax {#syntax}

A template is literal text with expressions in double braces.

```
S: {{ subtitle }}
```

The syntax resembles Handlebars, but it is not Handlebars. It is deliberately small. There are no loops, variables, partials, or operators. An expression is either a value or a function call.

- `{{ value }}` inserts a value.
- `{{ function(arguments) }}` inserts the function result.
- Text outside braces is written as-is.
- Braces cannot be escaped. A literal `{{` is not supported.
- Unknown values, unknown functions, and wrong argument counts are errors. Save is disabled until they are fixed.

Values are inserted as text. Anki renders HTML in fields, so a value that contains HTML, such as furigana, is rendered.

Function arguments are values or text in double quotes. Only the final result is trimmed.

### Conditionals {#conditionals}

Use a block to choose between two results.

```
{{#if empty(definition)}}
No definition
{{else}}
{{ definition }}
{{/if}}
```

`else` is optional and blocks can be nested. There is no `else if`.

A block tag that is alone on its line does not add a line break to the output. This keeps multi-line templates clean.

## Values {#values}

| Value | Description |
| --- | --- |
| `word` | The mined word. |
| `definition` | The definition in the dialog. |
| `subtitle` | The sentence text in the dialog. |
| `source` | The subtitle file or video name and timestamp. |
| `url` | The URL the card was mined from, when available. |
| `track1` | Subtitles from track 1. |
| `track2` | Subtitles from track 2. |
| `track3` | Subtitles from track 3. |
| `tags` | The card tags, separated by commas. |
| `subtitle_start_ms` | Start of the mined subtitle, in milliseconds. |
| `subtitle_end_ms` | End of the mined subtitle, in milliseconds. |
| `subtitle_duration_ms` | Duration of the mined subtitle, in milliseconds. |
| `subtitle_display_time` | Formatted start time of the mined subtitle. |
| `media_file_name` | The media file name, when available. |
| `subtitle_file_name` | The subtitle file name. |
| `deck` | The configured deck. |
| `note_type` | The configured note type. |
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
| `surrounding_subtitle(offset)` | The subtitle at an offset from the mined line. `0` is the mined line, `-1` the previous line, `1` the next. Empty when out of range. |
| `surrounding_subtitle_furigana(offset)` | Same as above, with furigana. Requires [annotations](../guides/annotation.md). |
| `prompt(text)` | Asks the browser's built-in AI model and inserts its answer. See [Prompts](#prompts). |

### Prompts {#prompts}

`prompt` sends text to the browser's built-in Prompt API and inserts the answer.

```
{{ prompt("Define {{ word }} in the context of: {{ subtitle }}") }}
```

The Prompt API is a browser feature rather than part of asbplayer. It is available in desktop Chrome once the built-in model has finished downloading. Without it, the field stays empty and its helper text reports the reason.

Prompts have side effects, so they run only after the values they use are filled in, with a short delay so that typing does not start a call per keystroke. Changing the sentence or definition starts another call. Mining history does not run prompts on its own; use the field's re-render button.

The built-in model runs on the device, so the prompt text is not sent to a server.

## Examples {#examples}

Write the sentence and definition on separate lines.

```
S: {{ subtitle }}
D: {{ definition }}
```

Include a separator only when the definition exists.

```
{{ word }}{{#if definition}} - {{/if}}{{ definition }}
```

Add the word reading when annotations are available.

```
{{ word }}{{#if word_reading}} ({{ word_reading }}){{/if}}
```

Blank out the mined word in the sentence.

```
{{ replace(subtitle, word, "＿＿") }}
```

Show the lines around the mined subtitle.

```
{{ surrounding_subtitle(-1) }}
{{ subtitle }}
{{ surrounding_subtitle(1) }}
```
