const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatDate(date: Date): string {
  const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][
    date.getDay()
  ];
  return `${weekday}, ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

export function formatDateShort(date: Date): string {
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()];
  const month = MONTHS[date.getMonth()].slice(0, 3);
  return `${weekday} ${date.getDate()} ${month} ${date.getFullYear()}`;
}

function formatShareDate(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

export interface ShareInput {
  dateKey: string;
  steps: number;
  par: number;
  hints: number;
  practice: boolean;
}

/**
 * Plain text, no emoji, no words from the ladder: the date, the score against
 * par, and one tile per step.
 */
export function buildShareText(input: ShareInput): string {
  const tiles = Array.from({ length: Math.max(1, input.steps) }, () => '\u25a0').join(' ');
  const lines = [
    `Rung — ${formatShareDate(input.dateKey)}`,
    input.practice ? 'Practice ladder' : 'Daily ladder',
    `${input.steps} steps · par ${input.par}`,
    tiles,
  ];
  if (input.hints > 0) {
    lines.push(`${input.hints} ${input.hints === 1 ? 'hint' : 'hints'} used`);
  }
  return lines.join('\n');
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
