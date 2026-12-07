# Tanooki Habit Web Push — thiết lập production

Tính năng Web Push được viết trong repository, nhưng **Vercel không tự chạy Supabase SQL, Edge Functions hay Cron**. Chưa triển khai ba bước backend bên dưới thì **thông báo chưa gửi được**, dù UI đã xuất hiện.

## 1. Áp dụng migration SQL

Mở Supabase Dashboard → SQL Editor của đúng project Tanooki và chạy duy nhất migration mới:

\`supabase/migrations/20261208010000_habit_web_push_reminders.sql\`

Không chạy lại toàn bộ migration Habit cũ nếu chúng đã tồn tại. Migration tạo:
- \`habit_reminders\`: tắt mặc định, giờ nhắc mặc định 20:00 theo múi giờ của thói quen;
- \`habit_push_subscriptions\`: thiết bị đồng ý nhận thông báo, phân quyền RLS và RPC đăng ký có kiểm tra endpoint;
- \`habit_push_deliveries\`: chống gửi trùng theo thói quen/thiết bị/ngày;
- \`register_habit_push_subscription\`: RPC chỉ người đăng nhập được gọi;
- \`claim_due_habit_push\`: RPC chỉ service_role được gọi.

Không có migration hay cron nào tự bật thông báo cho người dùng. Không chứa VAPID private key trong database ứng dụng.

## 2. Tạo khóa VAPID và deploy hai Edge Functions

Trên máy cài Node và Supabase CLI, sinh một cặp khóa (giữ private key kín):

\`\`\`bash
npx --yes web-push generate-vapid-keys
supabase login
supabase link --project-ref YOUR_SUPABASE_PROJECT_REF
\`\`\`

Trong Supabase Dashboard → Edge Functions → Secrets, thêm:

- \`VAPID_PUBLIC_KEY\`: Public Key từ lệnh trên;
- \`VAPID_PRIVATE_KEY\`: Private Key từ lệnh trên, **không bao giờ đưa vào frontend/Vercel/Git**;
- \`VAPID_SUBJECT\`: dạng \`mailto:your-real-email@example.com\`, do chủ project cung cấp;
- \`HABIT_PUSH_CRON_SECRET\`: một chuỗi bí mật dài, ngẫu nhiên (ví dụ sinh bằng \`openssl rand -hex 32\`).

\`SUPABASE_URL\` và \`SUPABASE_SERVICE_ROLE_KEY\` do Supabase cấp cho Edge Functions; không cấu hình service-role key trong Vercel.

Tại root repository:

\`\`\`bash
supabase functions deploy habit-push-config --no-verify-jwt
supabase functions deploy habit-push-dispatch --no-verify-jwt
\`\`\`

Bộ gửi \`habit-push-dispatch\` kiểm tra \`x-cron-secret\` với \`HABIT_PUSH_CRON_SECRET\`; nếu không đúng sẽ trả 401. Chỉ secret công khai \`VAPID_PUBLIC_KEY\` được trả qua endpoint config.

## 3. Kích hoạt Supabase Cron

Bật \`pg_cron\`, \`pg_net\` và Supabase Vault (nếu chưa bật) trong Supabase Dashboard.

Tạo **2 Vault secrets** (Dashboard → Vault), không lưu plaintext trong Git:

- \`tanooki_push_project_url\` = \`https://YOUR_SUPABASE_PROJECT_REF.supabase.co\`
- \`tanooki_push_dispatch_secret\` = **cùng giá trị** \`HABIT_PUSH_CRON_SECRET\` ở Edge Functions.

Chạy \`supabase/habit_web_push_cron_setup.sql\` trong Supabase SQL Editor. Cron chạy mỗi 5 phút; hàm chỉ gửi trong 30 phút từ giờ nhắc, khi Habit đang active, nằm trong lịch và chưa được check-in. Trùng lặp được chặn theo ngày địa phương của Habit.

Để kiểm tra cron:

\`\`\`sql
select jobid, jobname, schedule, active from cron.job
where jobname = 'tanooki_habit_push_every_five_minutes';
select * from cron.job_run_details order by start_time desc limit 10;
\`\`\`

Có thể dừng an toàn bằng \`select cron.unschedule('tanooki_habit_push_every_five_minutes');\`.

## 4. Bật trên iPhone

1. Yêu cầu iOS 16.4+, mở \`https://tanooki-note.vercel.app/\` bằng Safari.
2. Chia sẻ → Thêm vào Màn hình chính; **mở ứng dụng từ icon trên màn hình chính**.
3. Đăng nhập → Cài đặt → Thông báo thói quen → **Bật thông báo trên thiết bị này**. Cho phép quyền iOS.
4. Thói quen → chọn một Habit → Nhắc nhở → chỉnh giờ → **Bật nhắc**.
5. Kiểm tra với một giờ nhắc trong vài phút sắp tới, trên ngày có lịch nhưng chưa check-in.

Nhấn vào thông báo sẽ mở \`/?habit=<id>\` để xem Habit Detail và check-in. Nếu muốn kiểm tra sau giờ nhắc, phải chọn giờ tương lai; cron không gửi lại thông báo đã bỏ lỡ lâu.

**Lưu ý:** iOS có thể trì hoãn thông báo tùy mạng, chế độ tập trung, quản lý pin. Nếu người dùng từ chối quyền, phải sửa trong iPhone Settings. Ngừng nhận trên thiết bị: Cài đặt → Tắt thông báo; đăng xuất sẽ gỡ subscription trên thiết bị theo best effort.

## 5. Bảo mật và vận hành

- Không xuất \`SUPABASE_SERVICE_ROLE_KEY\`, \`VAPID_PRIVATE_KEY\`, hoặc \`HABIT_PUSH_CRON_SECRET\` trong JavaScript phía client, GitHub Actions logs hay Vercel \`VITE_*\`.
- DB RLS cô lập lịch nhắc và subscription mỗi tài khoản; chỉ RPC trusted dùng service role cho claim/send.
- Không gửi push cho Habit đã check-in, bị pause/archived hoặc ngày không theo lịch.
- Mỗi (Habit, thiết bị, ngày) gửi thành công tối đa một lần; lỗi tạm thời có thể retry tối đa 3 lần trong khoảng 30 phút. TTL của push là 30 phút.
- Endpoint 404/410 bị xóa khỏi danh sách.
- Kiểm tra \`habit_push_deliveries\` trong Supabase để debug \`sent / failed / skipped\`. Không công khai endpoint hay auth key.
