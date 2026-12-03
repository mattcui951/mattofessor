//! What one card reader read costs the CPU: OCR of the card band of a saved 3440x1440 game
//! screen, per language, as wall time and as CPU time over all threads (Windows OCR works on
//! several threads at once).
//!
//!     cargo run --release --example read_cost -- [png] [rounds]

#[cfg(not(windows))]
fn main() {}

#[cfg(windows)]
fn main() {
    use mattofessor_lib::ocr;
    use std::time::Instant;
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::System::Threading::{GetCurrentProcess, GetCurrentThread, GetProcessTimes, GetThreadTimes};

    fn cpu_ms() -> f64 {
        let (mut c, mut e, mut k, mut u) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
        unsafe { GetProcessTimes(GetCurrentProcess(), &mut c, &mut e, &mut k, &mut u).unwrap() };
        let t = |f: FILETIME| ((f.dwHighDateTime as u64) << 32 | f.dwLowDateTime as u64) as f64 / 10_000.0;
        t(k) + t(u)
    }
    fn thread_ms() -> f64 {
        let (mut c, mut e, mut k, mut u) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
        unsafe { GetThreadTimes(GetCurrentThread(), &mut c, &mut e, &mut k, &mut u).unwrap() };
        let t = |f: FILETIME| ((f.dwHighDateTime as u64) << 32 | f.dwLowDateTime as u64) as f64 / 10_000.0;
        t(k) + t(u)
    }

    let args: Vec<String> = std::env::args().skip(1).collect();
    let path = args.first().cloned().unwrap_or_else(|| concat!(env!("CARGO_MANIFEST_DIR"), "/testdata/cards-en-3440x1440.png").to_string());
    let rounds: usize = args.get(1).and_then(|a| a.parse().ok()).unwrap_or(10);
    let mut dec = png::Decoder::new(std::io::BufReader::new(std::fs::File::open(&path).unwrap()));
    dec.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
    let mut reader = dec.read_info().unwrap();
    let mut buf = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buf).unwrap();
    let (w, h) = (info.width, info.height);
    // The reader's band: 30% to 62% of a full window's height.
    let (y0, y1) = if h >= 1000 { ((h as f64 * 0.30) as u32, (h as f64 * 0.62) as u32) } else { (0, h) };
    let band: Vec<u8> = buf[(y0 * w * 4) as usize..(y1 * w * 4) as usize].to_vec();
    println!("{path}: {w}x{h}, band {w}x{}", y1 - y0);
    for lang in ["en", "zh"] {
        if !ocr::available(lang) {
            println!("{lang}: OCR not installed");
            continue;
        }
        let _ = ocr::read(&band, w, y1 - y0, lang);
        let (t, c, th) = (Instant::now(), cpu_ms(), thread_ms());
        let mut lines = 0;
        for _ in 0..rounds {
            lines = ocr::read(&band, w, y1 - y0, lang).map(|l| l.len()).unwrap_or(0);
        }
        let wall = t.elapsed().as_secs_f64() * 1000.0 / rounds as f64;
        let cpu = (cpu_ms() - c) / rounds as f64;
        let own = (thread_ms() - th) / rounds as f64;
        println!("{lang}: {wall:6.1} ms wall, {cpu:6.1} ms CPU per read ({:.1} cores busy while reading, {own:5.1} ms of it on the calling thread), {lines} lines", cpu / wall);
    }
}
