import type { DialogProps } from '@mui/material/Dialog';
import Dialog from '@mui/material/Dialog';
import { iosStatusBarClearanceTop } from '@project/common/ui/util';

const fullScreenDialogSlotProps = (fullScreen: boolean): DialogProps['slotProps'] => {
    if (!fullScreen) return undefined;
    return {
        paper: {
            elevation: 0,
            sx: {
                height: '100dvh',
                backgroundColor: 'background.paper',
                backgroundImage: 'none',
                paddingTop: iosStatusBarClearanceTop,
                paddingBottom: 'env(safe-area-inset-bottom)',
                paddingLeft: 'env(safe-area-inset-left)',
                paddingRight: 'env(safe-area-inset-right)',
            },
        },
    };
};

interface Props extends DialogProps {
    fullScreen: boolean;
    children: React.ReactNode;
}

const MobileFullScreenDialog: React.FC<Props> = ({ fullScreen, children, ...rest }) => {
    return (
        <Dialog fullScreen={fullScreen} slotProps={fullScreenDialogSlotProps(fullScreen)} {...rest}>
            {children}
        </Dialog>
    );
};

export default MobileFullScreenDialog;
