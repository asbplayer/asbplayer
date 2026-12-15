import { forwardRef, useCallback, useImperativeHandle, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import type { TemplateCompletion } from '@project/common/custom-field-template';

export interface TemplateSuggestionsHandle {
    focusFirst: () => void;
}

interface Props {
    completions: readonly TemplateCompletion[];
    settingsHref: string;
    annotationsEnabled: boolean;
    onInsert: (completion: TemplateCompletion) => void;
    onEditorKey: (event: React.KeyboardEvent<HTMLElement>) => void;
}

const TemplateSuggestions = forwardRef<TemplateSuggestionsHandle, Props>(function TemplateSuggestions(
    { completions, settingsHref, annotationsEnabled, onInsert, onEditorKey },
    ref
) {
    const { t } = useTranslation();
    const itemRefs = useRef<(HTMLElement | null)[]>([]);

    const annotationsDisabled = !annotationsEnabled;

    const focusNext = useCallback(
        (fromIndex: number, direction: 1 | -1): boolean => {
            for (let index = fromIndex + direction; index >= 0 && index < completions.length; index += direction) {
                if (completions[index].requiresAnnotations && annotationsDisabled) continue;

                itemRefs.current[index]?.focus();
                return true;
            }

            return false;
        },
        [annotationsDisabled, completions]
    );

    useImperativeHandle(
        ref,
        () => ({
            focusFirst: () => {
                focusNext(-1, 1);
            },
        }),
        [focusNext]
    );

    const handleKeyDown = (index: number) => (event: React.KeyboardEvent<HTMLElement>) => {
        if (event.key === 'Tab') {
            if (event.shiftKey) return;

            // Past the last enabled item, default Tab order moves focus to the editor.
            if (focusNext(index, 1)) event.preventDefault();
            return;
        }

        if (event.key === 'ArrowDown') {
            event.preventDefault();
            focusNext(index, 1);
            return;
        }

        if (event.key === 'ArrowUp') {
            event.preventDefault();
            focusNext(index, -1);
            return;
        }

        if (event.key === 'Enter' || event.key === ' ') return;

        if (event.metaKey || event.ctrlKey || event.altKey) {
            onEditorKey(event);
            return;
        }

        event.preventDefault();
        onEditorKey(event);
    };

    return (
        <Paper variant="outlined" sx={{ height: '100%', minHeight: 0, overflowY: 'auto' }}>
            <List>
                {completions.length === 0 && (
                    <ListItem>
                        <ListItemText
                            primary={t('customField.noMatches')}
                            slotProps={{ primary: { color: 'text.secondary' } }}
                        />
                    </ListItem>
                )}
                {completions.map((completion, index) => {
                    const disabled = completion.requiresAnnotations && annotationsDisabled;

                    return (
                        <ListItem
                            key={completion.name}
                            disablePadding
                            sx={{ alignItems: 'center', '&:hover': { backgroundColor: 'action.hover' } }}
                            secondaryAction={
                                disabled ? (
                                    <Tooltip
                                        title={t('customField.requiresAnnotationsSettings')}
                                        placement="top"
                                        disableInteractive
                                    >
                                        <IconButton
                                            component="a"
                                            href={`${settingsHref}#annotation`}
                                            target="_blank"
                                            rel="noopener"
                                            tabIndex={-1}
                                            color="warning"
                                            aria-label={t('customField.requiresAnnotationsSettings')}
                                        >
                                            <WarningAmberIcon fontSize="small" />
                                        </IconButton>
                                    </Tooltip>
                                ) : undefined
                            }
                        >
                            <ListItemButton
                                ref={(element) => {
                                    itemRefs.current[index] = element;
                                }}
                                disabled={disabled}
                                onMouseDown={(event) => event.preventDefault()}
                                onKeyDown={handleKeyDown(index)}
                                onClick={() => onInsert(completion)}
                                sx={{ flex: '1 1 auto', minWidth: 0, ...(disabled ? { pr: 7 } : {}) }}
                            >
                                <ListItemText
                                    primary={completion.label}
                                    slotProps={{ primary: { noWrap: true } }}
                                    sx={{ flex: '1 1 auto', minWidth: 0 }}
                                />
                            </ListItemButton>
                        </ListItem>
                    );
                })}
            </List>
        </Paper>
    );
});

export default TemplateSuggestions;
