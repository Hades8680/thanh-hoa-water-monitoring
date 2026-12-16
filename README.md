# Dashboard Giám sát Chất lượng Nước sạch Tỉnh Thanh Hóa

Hệ thống web quản lý và giám sát chất lượng nước sạch toàn tỉnh Thanh Hóa (Monorepo: **ReactJS + Tailwind CSS**, **NestJS + Prisma ORM**, **PostgreSQL**, **Docker Compose**), bám sát đầy đủ **PRD 1.0** với cả 6 màn hình `M1–M6`, 9 KPI (`K1–K9`), 10 thông số nhóm A và 6 vai trò phân quyền kèm bộ chuyển nhanh vai trò demo.

## 1. Cấu trúc Monorepo

- `apps/web` — Frontend React 19 + Vite + Tailwind CSS v4 + Recharts + Leaflet
- `apps/api` — Backend NestJS 11 + Prisma ORM + PostgreSQL + Swagger + ExcelJS + PDFKit
- `packages/shared` — Hằng số ngưỡng nhóm A, công thức KPI (`K1–K9`, xếp hạng 0–100), ma trận phân quyền RBAC
- `docker/` & `docker-compose.yml` — Đóng gói container sẵn sàng chạy local hoặc deploy lên server công ty

## 2. Chạy trực tiếp trên Localhost (không cần Docker)

### Bước 1: Cấu hình PostgreSQL
Cập nhật chuỗi kết nối PostgreSQL cục bộ vào file `.env` và `apps/api/.env`:
```env
DATABASE_URL="postgresql://<user>:<password>@localhost:5432/thanh_hoa_water?schema=public"
```

### Bước 2: Cài đặt & khởi tạo CSDL
```powershell
pnpm install
pnpm --filter @water/shared build
pnpm db:generate
pnpm db:push
pnpm db:seed
```

### Bước 3: Chạy song song Backend & Frontend
```powershell
pnpm dev
```
- **Giao diện Web:** `http://localhost:5173`
- **API Backend:** `http://localhost:3000/api`
- **Swagger API Docs:** `http://localhost:3000/api/docs`

## 3. Chạy & Deploy bằng Docker Compose

Khi chạy trên máy có Docker hoặc deploy lên server công ty:
```bash
docker compose up -d --build
```
- Truy cập giao diện và API tại cùng một cổng: `http://<server-ip>:8080`
- API trực tiếp (nếu cần): `http://<server-ip>:3000/api/docs`

## 4. Tài khoản Demo 6 vai trò (Mật khẩu: `Password@123`)

| Vai trò | Email | Phạm vi màn hình & dữ liệu |
| --- | --- | --- |
| Khách hàng (UBND tỉnh) | `khachhang@thanhhoa.gov.vn` | Toàn tỉnh · M1–M6 · Không đóng sự cố |
| CQ Quản lý cấp nước (Sở XD) | `quanlynuoc@thanhhoa.gov.vn` | Toàn tỉnh · M1–M6 · Giao việc, đóng sự cố |
| Cơ quan Y tế (CDC) | `yte@thanhhoa.gov.vn` | Toàn tỉnh · M1–M6 · Nhập ngoại kiểm, đóng sự cố vi sinh |
| Đơn vị vận hành | `vanhanh@thanhhoa.gov.vn` | Toàn tỉnh · M1, M3, M4, M5 · Thiết bị, gắn cờ QA/QC |
| Đơn vị cấp nước (Nghi Sơn) | `capnuoc.nghison@thanhhoa.gov.vn` | Chỉ dữ liệu Nghi Sơn · Ẩn/chặn M4 · Giải trình, nội kiểm |
| Phụ trách địa bàn (Hoằng Hóa) | `diaban.hoanghoa@thanhhoa.gov.vn` | Chỉ địa bàn Hoằng Hóa · M1, M3, M5 · Phản ánh K9 |
