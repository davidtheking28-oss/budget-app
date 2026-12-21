import { num, ratio } from './bizMath.js';

export const METRICS = [
  { key: 'views', label: 'צפיות' },
  { key: 'watch', label: 'זמן צפייה ממוצע (שניות)' },
  { key: 'saves', label: 'שמירות' },
  { key: 'shares', label: 'שיתופים' },
  { key: 'follows', label: 'עוקבים חדשים' },
  { key: 'leads', label: 'לידים' }
];

const filled = value => value !== undefined && value !== null && value !== '';

export const isComplete = video => METRICS.every(m => filled(video[m.key]));

export function measureDate(publishedAt) {
  const [y, m, d] = publishedAt.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10);
}

export function videoState(video, today) {
  if (isComplete(video)) return 'done';
  if (!video.publishedAt) return 'undated';
  return measureDate(video.publishedAt) <= today ? 'due' : 'waiting';
}

export const watchRate = video => (filled(video.watch) ? ratio(num(video.watch), num(video.seconds)) : null);

export function savedPerThousand(video) {
  if (!filled(video.saves) || !filled(video.shares)) return null;
  const rate = ratio(num(video.saves) + num(video.shares), num(video.views));
  return rate === null ? null : rate * 1000;
}

export function compareBy(videos, field) {
  const groups = new Map();
  for (const video of videos) {
    if (!video[field] || num(video.boost) > 0 || !isComplete(video)) continue;
    groups.set(video[field], [...(groups.get(video[field]) || []), video]);
  }
  const average = (list, key) => list.reduce((total, video) => total + num(video[key]), 0) / list.length;
  return [...groups].map(([name, list]) => ({
    name,
    count: list.length,
    views: average(list, 'views'),
    follows: average(list, 'follows'),
    leads: average(list, 'leads')
  })).sort((a, b) => b.leads - a.leads || b.follows - a.follows || b.views - a.views);
}
