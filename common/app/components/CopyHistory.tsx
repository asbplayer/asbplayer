import Drawer from '@project/common/components/Drawer';
import PanelDialog from '@project/common/components/PanelDialog';
import type { CopyHistoryItem } from '@project/common';
import { useTranslation } from 'react-i18next';
import CopyHistoryList from '@project/common/app/components/CopyHistoryList';
import type { MediaSources } from '@project/common/app/services/media-sources';

interface CopyHistoryProps {
    open: boolean;
    asDialog?: boolean;
    drawerWidth?: number;
    items: CopyHistoryItem[];
    showBackButton?: boolean;
    forceShowDownloadOptions?: boolean;
    sources?: MediaSources;
    onClose: () => void;
    onDelete: (item: CopyHistoryItem) => void;
    onDeleteAll: () => void;
    onAnki: (item: CopyHistoryItem) => void;
    onSelect?: (item: CopyHistoryItem) => void;
    onClipAudio: (item: CopyHistoryItem) => void;
    onDownloadImage: (item: CopyHistoryItem) => void;
    onDownloadSectionAsSrt?: (name: string, items: CopyHistoryItem[]) => void;
}

export default function CopyHistory(props: CopyHistoryProps) {
    const { t } = useTranslation();
    const { showBackButton, asDialog, ...copyHistoryListProps } = props;
    const label = `${t('bar.miningHistory')} (${props.items.length})`;

    if (asDialog) {
        return (
            <PanelDialog open={props.open} title={label} onClose={props.onClose}>
                <CopyHistoryList {...copyHistoryListProps} elevation={0} />
            </PanelDialog>
        );
    }

    return (
        <Drawer
            showBackButton={showBackButton ?? true}
            label={label}
            open={props.open}
            drawerWidth={props.drawerWidth}
            onClose={props.onClose}
        >
            <CopyHistoryList {...copyHistoryListProps} />
        </Drawer>
    );
}
