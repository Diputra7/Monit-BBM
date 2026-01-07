const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = 3001;

// Middleware
app.use(cors());
app.use(express.json());

// --- KONEKSI DATABASE ---
const dbPath = path.resolve(__dirname, 'monit_bbm.db');
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Gagal koneksi database:', err.message);
    } else {
        console.log('Terhubung ke database SQLite: monit_bbm.db');
    }
});


// ==========================================
// KODE API LOGIN (TARUH DISINI)
// ==========================================

app.post('/api/login', (req, res) => {
    const { username, password, role } = req.body;
    
    // Query: Cari user yang username, password, DAN role-nya cocok
    const sql = "SELECT * FROM users WHERE username = ? AND password = ? AND role = ?";
    
    db.get(sql, [username, password, role], (err, row) => {
        if (err) {
            console.error("Login Error:", err.message);
            return res.status(500).json({ error: "Database error" });
        }
        
        if (row) {
            // JIKA KETEMU (Login Sukses)
            res.json({ 
                message: "Login Berhasil", 
                username: row.username, 
                role: row.role 
            });
        } else {
            // JIKA TIDAK KETEMU (Login Gagal)
            res.status(401).json({ message: "Email atau Password salah!" });
        }
    });
});

// ... (Di bawahnya baru API lain seperti app.get, app.listen, dll) ...
db.serialize(() => {
    // 1. TABEL USERS
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL, 
        role TEXT NOT NULL CHECK(role IN ('admin', 'fuelman')),
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // --- SEEDING USER OTOMATIS (Email Baru) ---
    db.get("SELECT count(*) AS count FROM users", [], (err, row) => {
        if (err) {
            console.error("Error cek user:", err.message);
            return;
        }

        if (row.count === 0) {
            console.log("⚠️ Database User kosong. Membuat akun default...");
            const insertUser = "INSERT INTO users (username, password, role) VALUES (?, ?, ?)";
            
            // ADMIN
            db.run(insertUser, ["adminnbw@gmail.com", "admin123", "admin"], (err) => {
                if (!err) console.log("👤 Admin Created: adminnbw@gmail.com");
            });

            // FUELMAN
            db.run(insertUser, ["fuelmannbw@gmail.com", "12345", "fuelman"], (err) => {
                if (!err) console.log("👤 Fuelman Created: fuelmannbw@gmail.com");
            });
        } else {
            console.log("ℹ️ Database User sudah siap.");
        }
    });

    // 2. Tabel LAPORAN HARIAN (Header)
    // BENAR: Kolom 'total_bbm_terpakai' SUDAH DIHAPUS dari sini
    db.run(`CREATE TABLE IF NOT EXISTS laporan_harian (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tanggal DATE NOT NULL,
        shift TEXT,
        crew TEXT,
        supervisor TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // 3. Tabel LAPORAN PEMAKAIAN (Isi Baris)
    db.run(`CREATE TABLE IF NOT EXISTS detail_pemakaian (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        laporan_id INTEGER,
        unit TEXT,
        operator TEXT,
        lokasi TEXT,
        km_awal REAL,
        saldo_awal REAL,
        km_akhir REAL,
        saldo_akhir REAL,
        total_km REAL,  
        total_bbm_terpakai REAL,   
        jumlah_bbm_terpakai REAL,  
        rasio REAL,          
        keterangan TEXT,
        FOREIGN KEY (laporan_id) REFERENCES laporan_harian(id) ON DELETE CASCADE
    )`);

    console.log("Semua tabel berhasil dibuat/diperiksa dengan struktur terbaru.");
});

// --- API ENDPOINTS ---

app.get('/', (req, res) => {
    res.send('Server Monit BBM Siap (Fixed Header)!');
});

// 1. REGISTER USER
app.post('/api/register', (req, res) => {
    const { username, password, role } = req.body;
    const sql = `INSERT INTO users (username, password, role) VALUES (?, ?, ?)`;
    db.run(sql, [username, password, role], function(err) {
        if (err) return res.status(400).json({ error: err.message });
        res.json({ id: this.lastID, username, role });
    });
});

// 2. SIMPAN LAPORAN LENGKAP
app.post('/api/laporan', (req, res) => {
    // Frontend mengirim Header + Array Details
    // PERBAIKAN: Kita tidak lagi mengambil 'total_bbm_terpakai' untuk header
    const { tanggal, shift, crew, supervisor, details } = req.body;

    // A. Simpan Header
    // PERBAIKAN: SQL Query disesuaikan (hanya 4 kolom data)
    const sqlHeader = `INSERT INTO laporan_harian (tanggal, shift, crew, supervisor) VALUES (?, ?, ?, ?)`;
    
    // PERBAIKAN: Parameter array juga dikurangi jadi 4
    db.run(sqlHeader, [tanggal, shift, crew, supervisor], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        
        const laporanId = this.lastID;

        // B. Simpan Detail
        if (details && details.length > 0) {
            const placeholder = details.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(',');
            
            const sqlDetail = `INSERT INTO detail_pemakaian (
                laporan_id, unit, operator, lokasi, 
                km_awal, saldo_awal, km_akhir, saldo_akhir, 
                total_km, total_bbm_terpakai, jumlah_bbm_terpakai, rasio, keterangan
            ) VALUES ` + placeholder;
            
            let flatValues = [];
            details.forEach(item => {
                flatValues.push(
                    laporanId, 
                    item.unit, 
                    item.operator, 
                    item.lokasi, 
                    item.km_awal, 
                    item.saldo_awal, 
                    item.km_akhir, 
                    item.saldo_akhir, 
                    item.total_km, 
                    item.total_bbm_terpakai,   // Ini tetap ada (karena di tabel detail masih ada)
                    item.jumlah_bbm_terpakai, 
                    item.rasio, 
                    item.keterangan
                );
            });

            db.run(sqlDetail, flatValues, function(err) {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ message: "Laporan berhasil disimpan", laporanId: laporanId, itemsAdded: this.changes });
            });
        } else {
            res.json({ message: "Header disimpan, tapi tidak ada detail items", laporanId: laporanId });
        }
    });
});

// 3. GET SEMUA LAPORAN
app.get('/api/laporan', (req, res) => {
    const sql = `SELECT * FROM laporan_harian ORDER BY tanggal DESC`;
    db.all(sql, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ data: rows });
    });
});

// 4. GET DETAIL BERDASARKAN ID
app.get('/api/laporan/:id', (req, res) => {
    const sqlHeader = `SELECT * FROM laporan_harian WHERE id = ?`;
    const sqlDetail = `SELECT * FROM detail_pemakaian WHERE laporan_id = ?`;

    db.get(sqlHeader, [req.params.id], (err, header) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!header) return res.status(404).json({ error: "Laporan tidak ditemukan" });

        db.all(sqlDetail, [req.params.id], (err, details) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ header, details });
        });
    });
});

// 5. DELETE LAPORAN (Hapus Header + Detail otomatis karena CASCADE)
app.delete('/api/laporan/:id', (req, res) => {
    const id = req.params.id;
    const sql = `DELETE FROM laporan_harian WHERE id = ?`;
    db.run(sql, id, function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "Berhasil dihapus", changes: this.changes });
    });
});

// 6. UPDATE LAPORAN (PUT)
app.put('/api/laporan/:id', (req, res) => {
    const id = req.params.id;
    // Kita ambil data dari body request
    const { tanggal, shift, crew, supervisor, details } = req.body;

    // --- PERBAIKAN DI SINI ---
    // HAPUS 'total_bbm_terpakai' dari query UPDATE ini karena kolomnya tidak ada di tabel laporan_harian
    const sqlHeader = `UPDATE laporan_harian SET tanggal = ?, shift = ?, crew = ?, supervisor = ? WHERE id = ?`;
    
    // Pastikan urutan array-nya pas: [tanggal, shift, crew, supervisor, id]
    db.run(sqlHeader, [tanggal, shift, crew, supervisor, id], function(err) {
        if (err) return res.status(500).json({ error: "Gagal update header: " + err.message });

        // 2. Hapus Detail Lama
        db.run(`DELETE FROM detail_pemakaian WHERE laporan_id = ?`, id, function(err) {
            if (err) return res.status(500).json({ error: "Gagal hapus detail lama: " + err.message });

            // 3. Masukkan Detail Baru (Yang sudah diedit)
            if (details && details.length > 0) {
                const placeholder = details.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(',');
                
                // Kolom detail masih memiliki 'total_bbm_terpakai', jadi di sini AMAN
                const sqlDetail = `INSERT INTO detail_pemakaian (
                    laporan_id, unit, operator, lokasi, 
                    km_awal, saldo_awal, km_akhir, saldo_akhir, 
                    total_km, total_bbm_terpakai, jumlah_bbm_terpakai, rasio, keterangan
                ) VALUES ` + placeholder;
                
                let flatValues = [];
                details.forEach(item => {
                    flatValues.push(
                        id, item.unit, item.operator, item.lokasi, 
                        item.km_awal, item.saldo_awal, item.km_akhir, item.saldo_akhir, 
                        item.total_km, item.total_bbm_terpakai, item.jumlah_bbm_terpakai, item.rasio, item.keterangan
                    );
                });

                db.run(sqlDetail, flatValues, function(err) {
                    if (err) return res.status(500).json({ error: "Gagal insert detail baru: " + err.message });
                    res.json({ message: "Laporan berhasil diupdate" });
                });
            } else {
                res.json({ message: "Data berhasil disimpan (Detail kosong)" });
            }
        });
    });
});

app.listen(PORT, () => {
    console.log(`Server Monit BBM berjalan di http://localhost:${PORT}`);
    console.log(`Gunakan 'npm run dev' untuk development.`);
});


// --- BAGIAN BARU: TABLE PENGISIAN BBM ---
