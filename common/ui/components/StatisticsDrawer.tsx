import { useTranslation } from 'react-i18next';
import Drawer from '@project/common/ui/components/Drawer';
import PanelDialog from '@project/common/ui/components/PanelDialog';
import Statistics from '@project/common/ui/components/Statistics';
import type { StatisticsProps } from '@project/common/ui/components/Statistics';

interface Props extends StatisticsProps {
    open: boolean;
    asDialog?: boolean;
    showBackButton: boolean;
    drawerWidth?: number;
    onClose: () => void;
}

const StatisticsDrawer: React.FC<Props> = ({
    open,
    asDialog,
    showBackButton,
    drawerWidth,
    onClose,
    sx,
    ...statisticsProps
}) => {
    const { t } = useTranslation();

    if (asDialog) {
        return (
            <PanelDialog open={open} title={t('statistics.title')} onClose={onClose}>
                <Statistics
                    {...statisticsProps}
                    contentPadding={2}
                    sx={[
                        {
                            width: '100%',
                            flexGrow: 1,
                            minHeight: 0,
                            overflowY: 'auto',
                            backgroundColor: 'background.paper',
                            backgroundImage: 'none',
                            '--Paper-overlay': 'none',
                        },
                        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
                    ]}
                />
            </PanelDialog>
        );
    }

    return (
        <Drawer open={open} showBackButton={showBackButton} drawerWidth={drawerWidth} onClose={onClose}>
            <Statistics {...statisticsProps} sx={[{ width: '100%' }, ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]} />
        </Drawer>
    );
};
export default StatisticsDrawer;
