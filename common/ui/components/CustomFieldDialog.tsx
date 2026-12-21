import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import useMediaQuery from '@mui/material/useMediaQuery';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import CloseIcon from '@mui/icons-material/Close';
import InfoIcon from '@mui/icons-material/Info';
import Button from '@mui/material/Button';
import Box from '@mui/material/Box';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import MobileFullScreenDialog from '@project/common/ui/components/MobileFullScreenDialog';
import SettingsTextField from '@project/common/ui/components/SettingsTextField';
import TemplateSuggestions from '@project/common/ui/components/TemplateSuggestions';
import type { TemplateSuggestionsHandle } from '@project/common/ui/components/TemplateSuggestions';
import { compileTemplateUncached } from '@project/common/custom-field-template/template';
import { docsUrl } from '@project/common/util/project';
import type { TemplateCompletion } from '@project/common/custom-field-template';
import {
    caretContext,
    filterCompletions,
    insertCompletion,
    templateCompletions,
} from '@project/common/custom-field-template';
import { isMobile } from 'react-device-detect';

export interface CustomFieldTemplateDialogProps {
    open: boolean;
    name: string;
    existingNames: readonly string[];
    initialTemplate: string;
    language: string;
    settingsHref: string;
    annotationsEnabled: boolean;
    onSave: (name: string, template: string | undefined) => void;
    onClose: () => void;
}

const CustomFieldDialog: React.FC<CustomFieldTemplateDialogProps> = ({
    open,
    name,
    existingNames,
    initialTemplate,
    language,
    settingsHref,
    annotationsEnabled,
    onSave,
    onClose,
}) => {
    const { t } = useTranslation();
    // The popup UI misses the 'sm' breakpoint by 1 pixel so we manually specify a media query here
    const smallScreen = useMediaQuery('(max-width: 600px)');
    const fullScreen = isMobile || smallScreen;
    const [nameValue, setNameValue] = useState<string>(name);
    const [templateValue, setTemplateValue] = useState<string>(initialTemplate);
    const [prefix, setPrefix] = useState('');
    const [inStringLiteral, setInStringLiteral] = useState(false);
    const selection = useRef({ start: initialTemplate.length, end: initialTemplate.length });
    const prefixStart = useRef(initialTemplate.length);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const suggestionsRef = useRef<TemplateSuggestionsHandle>(null);
    const error = useMemo(() => {
        const compiled = compileTemplateUncached(templateValue);
        return compiled.ok ? undefined : compiled.errors[0];
    }, [templateValue]);
    const allCompletions = useMemo(() => filterCompletions(templateCompletions, prefix), [prefix]);
    // String literals are plain text now, so values and helpers cannot be inserted inside them.
    const completions = useMemo(() => (inStringLiteral ? [] : allCompletions), [allCompletions, inStringLiteral]);
    const trimmedName = nameValue.trim();
    const nameError =
        trimmedName !== name && existingNames.includes(trimmedName) ? t('customField.nameDuplicate') : undefined;
    const hasNameError = Boolean(nameError) || trimmedName === '';

    const handleTemplateChange = useCallback((event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const text = event.target.value;
        const start = event.target.selectionStart ?? text.length;
        const end = event.target.selectionEnd ?? text.length;

        setTemplateValue(text);
        selection.current = { start, end };

        const context = caretContext(text, start);
        prefixStart.current = context.prefixStart;
        setPrefix(context.inExpression ? context.prefix : '');
        setInStringLiteral(context.inString);
    }, []);

    const syncSelection = useCallback(
        (target: HTMLInputElement | HTMLTextAreaElement) => {
            const start = target.selectionStart ?? templateValue.length;
            const end = target.selectionEnd ?? templateValue.length;

            selection.current = { start, end };

            const context = caretContext(templateValue, start);
            prefixStart.current = context.prefixStart;
            // Caret moves without typing still need the prefix refreshed.
            setPrefix(context.inExpression ? context.prefix : '');
            setInStringLiteral(context.inString);
        },
        [templateValue]
    );

    const handleSelect = useCallback(
        (event: React.SyntheticEvent<HTMLInputElement>) => syncSelection(event.currentTarget),
        [syncSelection]
    );

    const handleInsert = useCallback(
        (completion: TemplateCompletion) => {
            const { start, end } = selection.current;
            const context = caretContext(templateValue, start);
            const hasSelection = start !== end;
            const replaceStart = hasSelection ? start : prefixStart.current;
            const insertion = insertCompletion(templateValue, replaceStart, end, completion, context);

            setTemplateValue(insertion.text);
            selection.current = { start: insertion.caret, end: insertion.caret };
            prefixStart.current = insertion.caret;
            setPrefix('');
            setInStringLiteral(false);

            requestAnimationFrame(() => {
                const textarea = textareaRef.current;

                if (textarea === null) return;

                textarea.focus();
                textarea.setSelectionRange(insertion.caret, insertion.caret);
            });
        },
        [templateValue]
    );

    const focusEditor = useCallback((caret: number) => {
        requestAnimationFrame(() => {
            const textarea = textareaRef.current;

            if (textarea === null) return;

            textarea.focus();
            textarea.setSelectionRange(caret, caret);
        });
    }, []);

    const applyEditorEdit = useCallback(
        (nextText: string, caret: number) => {
            setTemplateValue(nextText);
            selection.current = { start: caret, end: caret };

            const context = caretContext(nextText, caret);
            prefixStart.current = context.prefixStart;
            setPrefix(context.inExpression ? context.prefix : '');
            setInStringLiteral(context.inString);
            focusEditor(caret);
        },
        [focusEditor]
    );

    const handleEditorKey = useCallback(
        (event: React.KeyboardEvent<HTMLElement>) => {
            const { start, end } = selection.current;
            const text = templateValue;

            if (event.metaKey || event.ctrlKey || event.altKey) {
                focusEditor(start);
                return;
            }

            if (event.key === 'Backspace') {
                if (start !== end) applyEditorEdit(text.slice(0, start) + text.slice(end), start);
                else if (start > 0) applyEditorEdit(text.slice(0, start - 1) + text.slice(start), start - 1);
                else focusEditor(0);
                return;
            }

            if (event.key === 'Delete') {
                if (start !== end) applyEditorEdit(text.slice(0, start) + text.slice(end), start);
                else if (start < text.length) applyEditorEdit(text.slice(0, start) + text.slice(start + 1), start);
                else focusEditor(start);
                return;
            }

            if (event.key === 'ArrowLeft') {
                applyEditorEdit(text, start === end ? Math.max(0, start - 1) : start);
                return;
            }

            if (event.key === 'ArrowRight') {
                applyEditorEdit(text, start === end ? Math.min(text.length, end + 1) : end);
                return;
            }

            if (event.key === 'Home') {
                applyEditorEdit(text, 0);
                return;
            }

            if (event.key === 'End') {
                applyEditorEdit(text, text.length);
                return;
            }

            if (event.key.length === 1) {
                applyEditorEdit(text.slice(0, start) + event.key + text.slice(end), start + 1);
                return;
            }

            focusEditor(start);
        },
        [applyEditorEdit, focusEditor, templateValue]
    );

    return (
        <MobileFullScreenDialog open={open} fullScreen={fullScreen} maxWidth="sm" fullWidth onClose={onClose}>
            <Toolbar>
                <Typography variant="h6" sx={{ flexGrow: 1 }}>
                    {t('customField.title')}
                </Typography>
                <IconButton
                    component="a"
                    href={docsUrl(language, 'docs/reference/settings#custom-card-fields')}
                    target="_blank"
                    rel="noreferrer"
                    edge="start"
                >
                    <InfoIcon />
                </IconButton>
                <IconButton edge="end" onClick={onClose}>
                    <CloseIcon />
                </IconButton>
            </Toolbar>
            <DialogContent
                sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    minHeight: 0,
                    overflow: 'hidden',
                    height: fullScreen ? undefined : 'min(70vh, 640px)',
                    paddingTop: 0,
                }}
            >
                <SettingsTextField
                    label={t('customField.name')}
                    value={nameValue}
                    onChange={(event) => setNameValue(event.target.value)}
                    error={hasNameError}
                    helperText={nameError}
                    color="primary"
                    fullWidth
                />
                <Box sx={{ flex: 2, minHeight: 0 }}>
                    <TemplateSuggestions
                        ref={suggestionsRef}
                        completions={completions}
                        settingsHref={settingsHref}
                        annotationsEnabled={annotationsEnabled}
                        onInsert={handleInsert}
                        onEditorKey={handleEditorKey}
                    />
                </Box>
                <Box
                    sx={{
                        flex: 3,
                        minHeight: 0,
                        display: 'flex',
                        flexDirection: 'column',
                        '& > .MuiFormControl-root': {
                            flex: 1,
                            minHeight: 0,
                            display: 'flex',
                            flexDirection: 'column',
                        },
                    }}
                >
                    <SettingsTextField
                        label={t('customField.template')}
                        value={templateValue}
                        onChange={handleTemplateChange}
                        inputRef={textareaRef}
                        fullWidth
                        multiline
                        error={error !== undefined}
                        helperText={error ?? t('customField.templateHelper')}
                        color="primary"
                        sx={{
                            flex: 1,
                            minHeight: 0,
                            display: 'flex',
                            flexDirection: 'column',
                            '& .MuiInputBase-root': {
                                flex: 1,
                                minHeight: 0,
                                alignItems: 'stretch',
                                overflow: 'hidden',
                            },
                            '& .MuiInputBase-input': {
                                flex: 1,
                                height: '100% !important',
                                minHeight: 0,
                                overflowY: 'auto',
                            },
                        }}
                        slotProps={{
                            htmlInput: {
                                onSelect: handleSelect,
                                // `onSelect` misses some caret moves. Click and keyup cover the rest.
                                onClick: (event: React.MouseEvent<HTMLInputElement>) =>
                                    syncSelection(event.currentTarget),
                                onKeyUp: (event: React.KeyboardEvent<HTMLInputElement>) =>
                                    syncSelection(event.currentTarget),
                                onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
                                    if (event.key !== 'Tab' || event.shiftKey) return;
                                    if (completions.length === 0) return;

                                    event.preventDefault();
                                    suggestionsRef.current?.focusFirst();
                                },
                            },
                        }}
                    />
                </Box>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>{t('action.cancel')}</Button>
                <Button
                    disabled={error !== undefined || hasNameError}
                    onClick={() => onSave(trimmedName, templateValue.trim() === '' ? undefined : templateValue)}
                >
                    {t('action.save')}
                </Button>
            </DialogActions>
        </MobileFullScreenDialog>
    );
};

export default CustomFieldDialog;
