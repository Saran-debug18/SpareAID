/** Client-safe description of the signed-in user for the console shell. */
export type ShellUser = {
  name: string;
  email: string;
  role: string;
  holder: { id: string; code: string; name: string; active: boolean } | null;
};
