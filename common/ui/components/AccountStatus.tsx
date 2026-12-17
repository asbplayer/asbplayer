import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { AuthState } from '@project/common';

interface Props {
    authState: AuthState;
    busy: boolean;
    error: string;
    onSignIn: () => void;
    onSignOut?: () => void;
}

const AccountStatus = ({ authState, busy, error, onSignIn, onSignOut }: Props) => (
    <>
        {authState.signedIn ? (
            <>
                <Typography>Signed in as {authState.accountId}.</Typography>
                {onSignOut ? (
                    <Box sx={{ width: '100%' }}>
                        <Button variant="outlined" fullWidth disabled={busy} onClick={onSignOut}>
                            Sign out
                        </Button>
                    </Box>
                ) : null}
            </>
        ) : (
            <>
                <Typography>Connect this extension to an asbplayer account.</Typography>
                <Box sx={{ width: '100%' }}>
                    <Button variant="contained" fullWidth disabled={busy} onClick={onSignIn}>
                        Sign in
                    </Button>
                </Box>
            </>
        )}
        {error ? <Alert severity="error">{error}</Alert> : null}
    </>
);

export default AccountStatus;
