import crypto from 'crypto';

export const roomAliases = [
  'Moth',
  'Lumen',
  'Echo',
  'Vesper',
  'Cipher',
  'Nimbus',
  'Zephyr',
  'Aura',
  'Solaris',
  'Nova',
  'Drift',
  'Shade',
];

export function generateRoomCode(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Avoid easily confused chars (I, O, 1, 0)
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(crypto.randomInt(0, chars.length));
  }
  return result;
}

export function getRandomAlias(): string {
  const alias = roomAliases[crypto.randomInt(0, roomAliases.length)];
  const num = crypto.randomInt(10, 100);
  return `${alias} ${num}`;
}
