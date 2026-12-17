export interface OidcProvider {
    readonly id: string;
    readonly name: string;
}

export const oidcProviders: readonly OidcProvider[] = [
    { id: 'google', name: 'Google' },
    { id: 'github', name: 'GitHub' },
    { id: 'discord', name: 'Discord' },
];
