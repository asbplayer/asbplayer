import { useCallback, useRef, useState } from 'react';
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

interface Props {
    completions: readonly TemplateCompletion[];
    settingsHref: string;
    annotationsEnabled: boolean;
    onInsert: (completion: TemplateCompletion) => void;
    onEditorKey: (event: React.KeyboardEvent<HTMLElement>) => void;
}

const TemplateSuggestions = ({ completions, settingsHref, annotationsEnabled, onInsert, onEditorKey }: Props) => {
    const { t } = useTranslation();
    const itemRefs = useRef<(HTMLElement | null)[]>([]);
    const [activeIndex, setActiveIndex] = useState<number>();

    const annotationsDisabled = !annotationsEnabled;

    const completionDisabled = (completion: TemplateCompletion | undefined): boolean =>
        completion === undefined || (completion.requiresAnnotations && annotationsDisabled);

    const firstEnabledIndex = completions.findIndex((completion) => !completionDisabled(completion));
    const tabbableIndex =
        activeIndex !== undefined && !completionDisabled(completions[activeIndex]) ? activeIndex : firstEnabledIndex;

    const focusNext = useCallback(
        (fromIndex: number, direction: 1 | -1): boolean => {
            for (let index = fromIndex + direction; index >= 0 && index < completions.length; index += direction) {
                if (completions[index].requiresAnnotations && annotationsDisabled) continue;

                setActiveIndex(index);
                itemRefs.current[index]?.focus();
                return true;
            }

            return false;
        },
        [annotationsDisabled, completions]
    );

    const handleKeyDown = (index: number) => (event: React.KeyboardEvent<HTMLElement>) => {
        // Let the IME own composition key events.
        if (event.nativeEvent.isComposing || event.key === 'Process') return;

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

        if (event.key === 'Tab' || event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') return;

        if (event.metaKey || event.ctrlKey || event.altKey) {
            // Focus the editor synchronously and keep its selection; the browser
            // default (paste, select all, undo, ...) then acts on the editor.
            onEditorKey(event);
            return;
        }

        const editsSelection = ['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key);

        if (event.key.length === 1 || editsSelection) {
            event.preventDefault();
            onEditorKey(event);
        }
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
                                tabIndex={disabled ? -1 : index === tabbableIndex ? 0 : -1}
                                onFocus={() => setActiveIndex(index)}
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
};

export default TemplateSuggestions;
