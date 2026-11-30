// Hücre durum sabitleri
export const CELL_EMPTY = 0;     // Açılmamış boş kare
export const CELL_MARK = 1;      // Oyuncunun güvenli koyduğu X (hata saymaz)
export const CELL_CAT = 2;       // Bulunan ve sabitlenen gerçek kedi
export const CELL_AUTO_MARK = 3; // Bulunan kedinin bloke ettiği ince otomatik X
export const CELL_WRONG = 4;     // Kedi aranan ama kedi çıkmayan kare (kırmızı X)

// Sabit 8×8 oyun yapılandırması
export const BOARD_SIZE = 8;
export const MAX_MISTAKES = 3;

export const BOARD_CONFIG = {
  size: BOARD_SIZE,
  badge: '8×8',
  label: '8×8 Klasik',
  targetMs: 15,
  slaMs: 40,
};

// 8 farklı renkli bölge için yüksek kontrastlı defter kağıdı pastel paleti
export const REGION_PALETTE = [
  { fill: '#F9D5D3', name: 'Gül Kurusu' },
  { fill: '#FCE8B2', name: 'Sarı' },
  { fill: '#CBE8BA', name: 'Fıstık Yeşili' },
  { fill: '#C5E2F6', name: 'Gök Mavisi' },
  { fill: '#DEC9F2', name: 'Lavanta' },
  { fill: '#FAD6B5', name: 'Şeftali' },
  { fill: '#BFEAE0', name: 'Nane' },
  { fill: '#F4C7E0', name: 'Pembe' },
];

export function getRegionColor(regionId) {
  return REGION_PALETTE[regionId % REGION_PALETTE.length].fill;
}

export function getRegionName(regionId) {
  return REGION_PALETTE[regionId % REGION_PALETTE.length].name;
}
