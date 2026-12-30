const TAMIL_DAYS = [
  'ஞாயிற்றுக்கிழமை',
  'திங்கட்கிழமை',
  'செவ்வாய்க்கிழமை',
  'புதன்கிழமை',
  'வியாழக்கிழமை',
  'வெள்ளிக்கிழமை',
  'சனிக்கிழமை',
] as const;

const TAMIL_MONTHS = [
  'ஜனவரி',
  'பிப்ரவரி',
  'மார்ச்',
  'ஏப்ரல்',
  'மே',
  'ஜூன்',
  'ஜூலை',
  'ஆகஸ்ட்',
  'செப்டம்பர்',
  'அக்டோபர்',
  'நவம்பர்',
  'டிசம்பர்',
] as const;

/**
 * Formats a date string or Date object as e.g. "30 டிசம்பர் 2026, புதன்கிழமை".
 */
export function formatTamilDateAndDay(input?: string | Date | null): string {
  let d: Date;
  if (!input) {
    d = new Date();
  } else if (input instanceof Date) {
    d = input;
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    // Parse YYYY-MM-DD in local calendar without UTC day-shift
    const [y, m, day] = input.trim().split('-').map(Number);
    d = new Date(y, m - 1, day);
  } else {
    d = new Date(input);
  }

  if (Number.isNaN(d.getTime())) {
    d = new Date();
  }

  const dayNum = d.getDate();
  const monthName = TAMIL_MONTHS[d.getMonth()];
  const year = d.getFullYear();
  const dayName = TAMIL_DAYS[d.getDay()];

  return `${dayNum} ${monthName} ${year}, ${dayName}`;
}
