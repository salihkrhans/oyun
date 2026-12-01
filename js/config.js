// Hücre durum sabitleri
export const CELL_EMPTY = 0; // Açılmamış boş kare
export const CELL_MARK = 1;  // Oyuncunun güvenli koyduğu X (hata saymaz)
export const CELL_CAT = 2;   // Bulunan ve sabitlenen gerçek kedi
export const CELL_WRONG = 3; // Kedi aranan ama kedi çıkmayan kare (kırmızı X)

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

// 8 bölge için canlı, modern ve yüksek kontrastlı renk paleti
export const REGION_PALETTE = [
  { fill: '#FF8A80', rgb: [255, 138, 128], name: 'Mercan' },
  { fill: '#FFB74D', rgb: [255, 183, 77],  name: 'Turuncu' },
  { fill: '#FFE066', rgb: [255, 224, 102], name: 'Sarı' },
  { fill: '#69DB7C', rgb: [105, 219, 124], name: 'Yeşil' },
  { fill: '#4FD1C5', rgb: [79, 209, 197],  name: 'Turkuaz' },
  { fill: '#64B5F6', rgb: [100, 181, 246], name: 'Mavi' },
  { fill: '#B388FF', rgb: [179, 136, 255], name: 'Mor' },
  { fill: '#F48FB1', rgb: [244, 143, 177], name: 'Pembe' },
];

export function getRegionColor(regionId) {
  return REGION_PALETTE[regionId % REGION_PALETTE.length].fill;
}

export function getRegionName(regionId) {
  return REGION_PALETTE[regionId % REGION_PALETTE.length].name;
}
