const asset = name => new URL(`../assets/hero-gallery/${name}.webp`, import.meta.url).href;

// Focal points are percentages of the thumbnail's available crop, as in object-position.
export const photos = [
  {
    thumbnail: asset('team-thumb'), full: asset('team'), width: 1276, height: 871, focal: [50, 50],
    alt: { en: 'The Gary Visa and Visa Star World team', vi: 'Đội ngũ Gary Visa và Visa Star World' }
  },
  {
    thumbnail: asset('office-thumb'), full: asset('office'), width: 1280, height: 960, focal: [50, 90],
    alt: { en: 'A group discussion at the Visa Star World office', vi: 'Buổi trao đổi nhóm tại văn phòng Visa Star World' }
  },
  {
    thumbnail: asset('customers-thumb'), full: asset('customers'), width: 1920, height: 1440, focal: [50, 42],
    alt: { en: 'Staff and customers with Hanoi souvenirs', vi: 'Nhân viên và khách hàng cùng quà lưu niệm Hà Nội' }
  }
];
