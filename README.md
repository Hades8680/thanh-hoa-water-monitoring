# Hệ thống Giám sát Chất lượng Nước sạch Tỉnh Thanh Hóa

Hệ thống web quản lý và giám sát tập trung chất lượng nước sạch toàn tỉnh Thanh Hóa (Monorepo: **ReactJS + Tailwind CSS**, **NestJS + Prisma ORM**, **PostgreSQL**, **Docker Compose**), bao gồm đầy đủ 6 phân hệ giám sát, 9 chỉ số KPI (`K1–K9`), 10 thông số nhóm A và phân quyền chặt chẽ theo 6 vai trò quản lý.

## 1. Cấu trúc Monorepo

- `apps/web` — Frontend React 19 + Vite + Tailwind CSS v4 + Recharts + Leaflet
- `apps/api` — Backend NestJS 11 + Prisma ORM + PostgreSQL + Swagger + ExcelJS + PDFKit
- `packages/shared` — Hằng số quy chuẩn nhóm A, công thức KPI (`K1–K9`, xếp hạng 0–100), ma trận phân quyền RBAC
- `docker/` & `docker-compose.yml` — Đóng gói container chạy local hoặc triển khai lên server

## 2. 6 Phân hệ giám sát chính

1. **Tổng quan toàn tỉnh:** 6 thẻ KPI (`K1, K2, K3, K5`, số đơn vị vi phạm, `K9`), bản đồ tổng quan, danh sách cảnh báo đang mở kèm người phụ trách, xu hướng WQCI 30 ngày, 5 đơn vị cần chú ý.
2. **Xếp hạng đơn vị:** Bảng điểm tổng hợp 0–100 (`50% K1 + 20% K4 + 20% K7 + 10% K8`), theo dõi nghĩa vụ tuân thủ K7 và hồ sơ chi tiết 6 tháng.
3. **Bản đồ & Chi tiết trạm:** Phân lớp nhà máy, vùng phục vụ, trạm quan trắc; biểu đồ `pH / Độ đục / Clo dư tự do` kèm đường ngưỡng; bản ghi đo gốc bất biến & gắn cờ QA/QC; 10 cảnh báo & 10 mẫu lab gần nhất.
4. **Thiết bị & Vận hành:** Danh mục thiết bị, uptime K5, tỷ lệ kiểm định thiết bị đo pháp lý K6, cảnh báo sắp hết hạn ≤30 ngày, ticket bảo trì và chi tiết thiết bị.
5. **Sự cố & Xử lý:** Quy trình xử lý 5 bước (`Mới → Đã thông báo/tiếp nhận → Đang xử lý → Chờ xác minh → Đã đóng`), leo thang 1h/4h/24h, kiểm tra điều kiện ổn định ≥6 giờ, tự sinh lịch hậu kiểm và quản lý phản ánh người dân K9.
6. **Báo cáo & Ngoại kiểm:** Nhập kết quả xét nghiệm (thủ công, Excel, API), đối chiếu nguồn dữ liệu K8, xuất báo cáo Excel/PDF theo tuần/tháng/quý, quản lý lịch hậu kiểm, cấu hình ngưỡng quy chuẩn và Nhật ký kiểm toán (Audit Log).

## 3. Triển khai bằng Docker Compose

```bash
cp .env.example .env
# Cập nhật JWT_SECRET và POSTGRES_PASSWORD trong .env cho môi trường production
docker compose up -d --build
```
- **Giao diện Web & API:** `http://<server-ip>:8080`
- **Tài liệu API (Swagger):** `http://<server-ip>:8080/api/docs`

## 4. Chạy phát triển trên Localhost

```powershell
pnpm install
pnpm --filter @water/shared build
pnpm db:generate
pnpm db:push
pnpm db:seed
pnpm dev
```
- Frontend: `http://localhost:5173` · Backend: `http://localhost:3000/api`

## 5. Tài khoản khởi tạo theo 6 vai trò (Mật khẩu khởi tạo: `Password@123`)

| Vai trò | Email đăng nhập | Phạm vi phân hệ & dữ liệu |
| --- | --- | --- |
| Lãnh đạo UBND tỉnh | `khachhang@thanhhoa.gov.vn` | Toàn tỉnh · Toàn bộ phân hệ · Theo dõi & chỉ đạo (không đóng sự cố) |
| CQ Quản lý cấp nước (Sở XD) | `quanlynuoc@thanhhoa.gov.vn` | Toàn tỉnh · Toàn bộ phân hệ · Giao việc, đóng sự cố hóa lý/vận hành |
| Cơ quan Y tế (CDC) | `yte@thanhhoa.gov.vn` | Toàn tỉnh · Toàn bộ phân hệ · Nhập ngoại kiểm, đóng sự cố vi sinh |
| Đơn vị vận hành | `vanhanh@thanhhoa.gov.vn` | Toàn tỉnh · Tổng quan, Bản đồ trạm, Thiết bị, Sự cố · Gắn cờ QA/QC |
| Đơn vị cấp nước (Nghi Sơn) | `capnuoc.nghison@thanhhoa.gov.vn` | Chỉ dữ liệu Nghi Sơn · Ẩn/chặn Thiết bị & Vận hành · Giải trình, nội kiểm |
| Phụ trách địa bàn (Hoằng Hóa) | `diaban.hoanghoa@thanhhoa.gov.vn` | Chỉ địa bàn Hoằng Hóa · Tổng quan, Bản đồ trạm, Sự cố & Phản ánh K9 |
