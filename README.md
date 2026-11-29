# Johnie English — Backend API

REST API cho hệ thống quản lý học & luyện tập Tiếng Anh **Johnie English LMS**, xây dựng bằng **Node.js + Express + TypeScript + Mongoose (MongoDB)**.

## Tính năng chính

- **Xác thực Google OAuth 2.0 & RBAC**: Xác minh Google ID Token phía server, cấp JWT Access Token + Refresh Token xoay vòng (`HttpOnly` cookie), tự động phân quyền `TEACHER` (qua `TEACHER_EMAILS`) và `STUDENT`.
- **Quản lý lớp học**: Tạo lớp tự sinh mã tham gia 6 ký tự, học sinh tham gia lớp theo mã, danh sách thành viên.
- **Kho đề phân cấp 3 tầng**: `Khối/Lớp` (Tiểu học Lớp 1–5, THCS 6–9, THPT 10–12, Cambridge, IELTS 6.0+, IELTS 7.0+) → `Unit` → `Đề thi`.
- **Import đề PDF & Visual Builder**: Upload file đề `.pdf` tự động tách đoạn đọc, câu hỏi & đáp án (qua `multer` + Python `pymupdf`), hỗ trợ 5 dạng câu hỏi (trắc nghiệm, điền từ, đúng/sai, sắp xếp đoạn, tự luận).
- **Giao bài & Phòng thi bảo mật**: Chặn rò rỉ đáp án trước khi nộp bài, tự động lưu bài làm, chấm điểm phía server + chấm tay tự luận, xuất bảng điểm Excel (`.csv` UTF-8 BOM), Sổ tay lỗi sai, Bảng xếp hạng & Thông báo.

## Cài đặt & Chạy local

```bash
npm install
cp .env.example .env
# Điền MONGODB_URL, GOOGLE_CLIENT_ID, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, TEACHER_EMAILS vào .env
npm run dev
```

## Build production

```bash
npm run build
npm start
```
