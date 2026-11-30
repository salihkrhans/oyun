// Hücre durum sabitleri
export const CELL_EMPTY = 0;
export const CELL_MARK = 1; // X (Kedi olamaz)
export const CELL_CAT = 2;  // Kedi

// Zorluk profilleri ve hedef SLA süreleri
export const DIFFICULTIES = {
  easy: {
    id: 'easy',
    label: 'Kolay',
    size: 6,
    badge: '6×6',
    targetMs: 5,
    slaMs: 15,
  },
  medium: {
    id: 'medium',
    label: 'Orta',
    size: 8,
    badge: '8×8',
    targetMs: 15,
    slaMs: 40,
  },
  hard: {
    id: 'hard',
    label: 'Zor',
    size: 10,
    badge: '10×10',
    targetMs: 40,
    slaMs: 120,
  },
  stress: {
    id: 'stress',
    label: 'Stres Testi',
    size: 14,
    badge: '14×14',
    targetMs: 180,
    slaMs: 600,
  },
};

export const DEFAULT_DIFFICULTY = 'medium';

// 14 farklı bölge için defter kağıdı estetiğine uygun pastel renkler ve Türkçe adları
export const REGION_PALETTE = [
  { fill: '#F9D5D3', name: 'Gül Kurusu' },
  { fill: '#FCE8B2', name: 'Sarı' },
  { fill: '#CBE8BA', name: 'Fıstık Yeşili' },
  { fill: '#C5E2F6', name: 'Gök Mavisi' },
  { fill: '#DEC9F2', name: 'Lavanta' },
  { fill: '#FAD6B5', name: 'Şeftali' },
  { fill: '#BFEAE0', name: 'Nane' },
  { fill: '#F4C7E0', name: 'Pembe' },
  { fill: '#E2E7B3', name: 'Limon' },
  { fill: '#C8D3F5', name: 'Buz Mavisi' },
  { fill: '#E8D4BE', name: 'Bej' },
  { fill: '#D0EBC8', name: 'Adaçayı' },
  { fill: '#F3C8C2', name: 'Mercan' },
  { fill: '#D8D3E8', name: 'Lila' },
];

export function getRegionColor(regionId) {
  return REGION_PALETTE[regionId % REGION_PALETTE.length].fill;
}

export function getRegionName(regionId) {
  return REGION_PALETTE[regionId % REGION_PALETTE.length].name;
}
