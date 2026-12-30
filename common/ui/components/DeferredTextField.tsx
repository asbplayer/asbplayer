import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import SettingsTextField from '@project/common/ui/components/SettingsTextField';

export interface DeferredTextFieldProps {
    label: ReactNode;
    value: string;
    validate?: (value: string) => boolean;
    onCommit: (value: string) => void;
}

/** A settings text field that commits on blur or Enter, and reverts to the last committed value when invalid. */
const DeferredTextField = ({ label, value, validate, onCommit }: DeferredTextFieldProps) => {
    const [inputValue, setInputValue] = useState(value);
    const editingRef = useRef(false);

    useEffect(() => {
        if (!editingRef.current) setInputValue(value);
    }, [value]);

    const valid = validate ? validate(inputValue) : true;

    const commit = () => {
        editingRef.current = false;
        if (!valid) {
            setInputValue(value);
            return;
        }
        if (inputValue !== value) onCommit(inputValue);
    };

    return (
        <SettingsTextField
            label={label}
            value={inputValue}
            error={!valid}
            onChange={(e) => {
                editingRef.current = true;
                setInputValue(e.target.value);
            }}
            onBlur={commit}
            onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLElement).blur();
            }}
        />
    );
};

export default DeferredTextField;
