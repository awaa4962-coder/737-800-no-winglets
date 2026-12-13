//! Real frozen Worker traffic and the complete historical fixture table.
//! Run node qa/parity17.cjs first, then cargo test -p lod --test parity17 --release -- --ignored.
use std::io::{Read, Write};
use std::path::Path;
use std::time::Instant;

#[test]
#[ignore = "requires browser packet trace produced by qa/parity17.cjs"]
fn parity17() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap();
    let source = root.join(".stage17-qa/parity17/packets.bin");
    let mut bytes = Vec::new();
    std::fs::File::open(source)
        .expect("run node qa/parity17.cjs")
        .read_to_end(&mut bytes)
        .unwrap();
    let (chunks, remainder) = bytes.as_chunks::<4>();
    assert!(remainder.is_empty());
    let words = chunks
        .iter()
        .copied()
        .map(u32::from_le_bytes)
        .collect::<Vec<_>>();
    let mut remaining = &words[..];
    let mut report =
        String::from("case,vertices,source_indices,segments,result_indices,delta,native_us\n");
    let mut reduced = [0; 2];
    let mut max_error_delta = 0f64;
    for i in 0..339 {
        let (header, data) = remaining.split_at(10);
        let [n, ni, slots, segments, flags, colors, len, expected_count, lo, hi]: [u32; 10] =
            header.try_into().unwrap();
        let expected_error = f64::from_bits(lo as u64 | ((hi as u64) << 32));
        let (input, tail) = data.split_at(len as usize);
        let start = Instant::now();
        let result = lod::simplify(
            input,
            n as usize,
            ni as usize,
            slots as usize,
            segments as usize,
            flags,
            colors as usize,
        )
        .unwrap();
        let elapsed = start.elapsed().as_secs_f64() * 1e6;
        let mut delta = 0.;
        if let Some(out) = result {
            assert_ne!(expected_count, u32::MAX, "unexpected reduction for {i}");
            let (indices, tail) = tail.split_at(expected_count as usize);
            let (bounds, tail) = tail.split_at(segments as usize * 6);
            let (ranges, tail) = tail.split_at(segments as usize * 2);
            assert_eq!(out.indices, indices, "index mismatch {i}");
            assert_eq!(out.ranges, ranges, "segment range mismatch {i}");
            assert_eq!(out.bounds, bounds, "AABB mismatch {i}");
            delta = (out.error - expected_error).abs();
            assert!(delta < 1e-14, "error estimate {i}: {delta}");
            max_error_delta = max_error_delta.max(delta);
            reduced[usize::from(i >= 115)] += 1;
            remaining = tail;
        } else {
            assert_eq!(
                expected_count,
                u32::MAX,
                "unexpected unchanged geometry {i}"
            );
            remaining = tail;
        }
        report.push_str(&format!(
            "{i},{n},{ni},{segments},{},{delta},{elapsed:0.3}\n",
            expected_count.min(ni)
        ));
    }
    assert!(remaining.is_empty());
    assert_eq!(reduced, [95, 147]);
    let dest = root.join(if std::env::var("NG_QA_PHASE").as_deref() == Ok("20") {
        "第二十阶段验收/parity17"
    } else if std::env::var("NG_QA_PHASE").as_deref() == Ok("19") {
        "第十九阶段验收/parity17"
    } else {
        "第十七阶段验收/parity17"
    });
    std::fs::create_dir_all(&dest).unwrap();
    std::fs::File::create(dest.join("native.csv"))
        .unwrap()
        .write_all(report.as_bytes())
        .unwrap();
    println!("Rust native: 115 real, 224 synthetic, reduced={reduced:?}, maxErrorDelta={max_error_delta}");
}
