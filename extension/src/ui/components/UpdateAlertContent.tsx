import { Trans } from 'react-i18next';
import Link from '@mui/material/Link';

interface Props {
    readonly version: string;
    readonly href: string;
}

export default function UpdateAlertContent({ version, href }: Props) {
    return (
        <Trans
            i18nKey="update.alert"
            values={{ version }}
            components={[<Link key="release-notes" color="primary" target="_blank" rel="noreferrer" href={href} />]}
        />
    );
}
