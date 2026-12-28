/** Shared colours, fonts and tone vocabulary for the making-of film. */
export const colors = {
  bg: '#0f0d0a',
  bgSoft: '#1a1611',
  panel: '#1f1c17',
  ink: '#f3ead9',
  inkBright: '#fbf3e4',
  dim: '#b7a98f',
  faint: '#7d7263',
  gold: '#f0b45a',
  goldSoft: '#f6cf8f',
  line: '#3a342a',
  ok: '#8fd18f',
  mid: '#ffb86b',
  fail: '#ff7a6b',
};

export const serif = 'Georgia, "DejaVu Serif", "Times New Roman", serif';
export const sans = 'Inter, "DejaVu Sans", system-ui, -apple-system, "Segoe UI", sans-serif';

/** The three verdicts every still can carry: rejected / still working on it / agreed. */
export const TONES = {
  fail: { mark: '✕', label: 'Didn’t work', color: colors.fail, bg: 'rgba(255,122,107,0.16)', border: 'rgba(255,122,107,0.55)' },
  mid: { mark: '↻', label: 'A pass', color: colors.mid, bg: 'rgba(255,184,107,0.14)', border: 'rgba(255,184,107,0.5)' },
  ok: { mark: '✓', label: 'Agreed', color: colors.ok, bg: 'rgba(143,209,143,0.15)', border: 'rgba(143,209,143,0.55)' },
};

/** Story stills are source PNGs (opencode/…, artifacts/…); prepare-stills.py copies them to
 *  public/story/<basename>.jpg and this is the matching public path. */
export const storyFile = (src) => `story/${src.split('/').pop().replace(/\.[^.]+$/, '')}.jpg`;

/** Author credit — name from GitHub (uzairdeveloper223) and https://uzair.is-a.dev/llms.txt. */
export const credit = {
  name: 'Uzair Mughal',
  role: 'Full-stack developer & security researcher',
  site: 'uzair.is-a.dev',
  siteUrl: 'https://uzair.is-a.dev/',
  github: 'github.com/uzairdeveloper223',
  githubUrl: 'https://github.com/uzairdeveloper223',
  links: 'uzair.is-a.dev · github.com/uzairdeveloper223',
};
