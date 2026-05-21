const PROVIDER_ALIASES: Record<string, string> = {
  googlemail: 'gmail',
  hotmail: 'outlook',
  live: 'outlook',
  msn: 'outlook',
  me: 'icloud',
  mac: 'icloud',
  ymail: 'yahoo',
  rocketmail: 'yahoo',
};

export function inferEmailType(email: string | null | undefined): string {
  if (!email) return 'unknown';

  const atIndex = email.lastIndexOf('@');
  if (atIndex < 0) return 'unknown';

  const domain = email
    .slice(atIndex + 1)
    .trim()
    .toLowerCase()
    .replace(/^[^a-z0-9]+/, '');
  const firstLabel = domain.split('.')[0]?.replace(/[^a-z0-9-]/g, '') ?? '';
  if (!firstLabel) return 'unknown';

  return PROVIDER_ALIASES[firstLabel] ?? firstLabel;
}
