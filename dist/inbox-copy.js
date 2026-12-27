// Texts for the newer parts of the staff inbox. The inbox reads them from here, because a browser can keep an older copy of the shared portal texts for a few hours.
export const inboxCopy={
 en:{
  views:'Show conversations',all:'All',unread:'Unread',waiting:'Waiting',mine:'Mine',
  counts:(unread,waiting)=>`${unread} unread, ${waiting} waiting for a reply.`,
  waited:'Waiting',now:'Now',draft:'Draft: ',team:'Team: ',owner:'Owner: ',you:'You',
  noMatch:'No conversations match.',showAll:'Show all',
  today:'Today',yesterday:'Yesterday',latest:'New messages ↓',
  back:'← Back to the list',claim:'Assign to me',quick:'Ready-made replies',
  awayEmail:'The visitor is away. They see a reply here only if they come back to the same browser tab, so email them too:',
  awayNoEmail:'The visitor is away and left no email address. They see a reply only if they come back to the same browser tab.'
 },
 vi:{
  views:'Hiển thị cuộc trò chuyện',all:'Tất cả',unread:'Chưa đọc',waiting:'Đang chờ',mine:'Của tôi',
  counts:(unread,waiting)=>`${unread} chưa đọc, ${waiting} đang chờ phản hồi.`,
  waited:'Đã chờ',now:'Vừa xong',draft:'Bản nháp: ',team:'Đội ngũ: ',owner:'Phụ trách: ',you:'Bạn',
  noMatch:'Không có cuộc trò chuyện phù hợp.',showAll:'Hiện tất cả',
  today:'Hôm nay',yesterday:'Hôm qua',latest:'Tin nhắn mới ↓',
  back:'← Quay lại danh sách',claim:'Tôi phụ trách',quick:'Câu trả lời mẫu',
  awayEmail:'Khách đang vắng mặt. Họ chỉ thấy phản hồi tại đây nếu quay lại đúng tab trình duyệt đó, vì vậy hãy gửi cả email:',
  awayNoEmail:'Khách đang vắng mặt và không để lại email. Họ chỉ thấy phản hồi nếu quay lại đúng tab trình duyệt đó.'
 }
};

// Staff choose one, check it and send it themselves. Nothing here is sent automatically.
export const quickReplies=[
 {label:{en:'Greeting',vi:'Chào hỏi'},
  en:'Hello! Thank you for contacting Gary Agency. How can we help you today?',
  vi:'Xin chào! Cảm ơn bạn đã liên hệ Gary Agency. Chúng tôi có thể hỗ trợ gì cho bạn?'},
 {label:{en:'Ask about their situation',vi:'Hỏi về tình trạng hiện tại'},
  en:'To point you to the right option, could you tell us your nationality, the visa or permit you have now, and when it expires?',
  vi:'Để tư vấn đúng lựa chọn, bạn vui lòng cho biết quốc tịch, loại visa hoặc giấy phép hiện có và ngày hết hạn nhé?'},
 {label:{en:'Checking for them',vi:'Đang kiểm tra'},
  en:'Let me check this for you. I’ll reply here or by email as soon as I know.',
  vi:'Để tôi kiểm tra thông tin này. Tôi sẽ phản hồi bạn tại đây hoặc qua email ngay khi có kết quả.'},
 {label:{en:'Passport and ID documents',vi:'Hộ chiếu và giấy tờ tùy thân'},
  en:'Please don’t share passport or ID details in this chat. Create an account on our website, start an application, then upload your documents there, where they stay private.',
  vi:'Vui lòng không gửi thông tin hộ chiếu hoặc giấy tờ tùy thân trong khung chat này. Bạn hãy tạo tài khoản trên trang web của chúng tôi, tạo hồ sơ, rồi tải giấy tờ lên tại đó để được lưu riêng tư.'}
];
