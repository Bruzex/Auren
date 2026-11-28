export const roomDurations = [
  { value: '1h', label: '1 hour' },
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
] as const;

export const roomPrinciples = [
  { title: 'No names', body: 'Everyone appears under a random alias.' },
  { title: 'No history', body: 'Messages vanish when the room closes.' },
  { title: 'Disappearing', body: 'Rooms automatically expire and purge all messages.' },
];
