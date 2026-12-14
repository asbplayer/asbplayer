import { forwardRef, useImperativeHandle, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import type { TemplateCompletion } from '@project/common/custom-field-template';

export interface TemplateSuggestionsHandle {
    focusFirst: () => void;
}

interface Props {
    completions: readonly TemplateCompletion[];
    onInsert: (completion: TemplateCompletion) => void;
    onEditorKey: (event: React.KeyboardEvent<HTMLElement>) => void;
}

const TemplateSuggestions = forwardRef<TemplateSuggestionsHandle, Props>(function TemplateSuggestions(
    { completions, onInsert, onEditorKey },
    ref
) {
    const { t } = useTranslation();
    const itemRefs = useRef<(HTMLElement | null)[]>([]);

    useImperativeHandle(
        ref,
        () => ({
            focusFirst: () => itemRefs.current[0]?.focus(),
        }),
        []
    );

    const focusAt = (index: number) => itemRefs.current[index]?.focus();

    const handleKeyDown = (index: number) => (event: React.KeyboardEvent<HTMLElement>) => {
        if (event.key === 'Tab') {
            if (event.shiftKey) return;

            // Past the last item, default Tab order moves focus to the editor.
            if (index + 1 >= completions.length) return;

            event.preventDefault();
            focusAt(index + 1);
            return;
        }

        if (event.key === 'ArrowDown') {
            event.preventDefault();
            focusAt(index + 1);
            return;
        }

        if (event.key === 'ArrowUp') {
            event.preventDefault();
            focusAt(index - 1);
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
                {completions.map((completion, index) => (
                    <ListItem key={completion.name} disablePadding>
                        <ListItemButton
                            ref={(element) => {
                                itemRefs.current[index] = element;
                            }}
                            onMouseDown={(event) => event.preventDefault()}
                            onKeyDown={handleKeyDown(index)}
                            onClick={() => onInsert(completion)}
                        >
                            <ListItemText
                                primary={completion.label}
                                slotProps={{ primary: { noWrap: true } }}
                                sx={{ flex: '1 1 auto', minWidth: 0 }}
                            />
                            {completion.requiresAnnotations && (
                                <Typography
                                    variant="caption"
                                    color="text.secondary"
                                    noWrap
                                    sx={{ flex: '0 100 auto', minWidth: 0, ml: 1 }}
                                >
                                    {t('customField.requiresAnnotations')}
                                </Typography>
                            )}
                        </ListItemButton>
                    </ListItem>
                ))}
            </List>
        </Paper>
    );
});

export default TemplateSuggestions;
