use super::*;

#[test]
fn states() {
    let now = 100 * LATE_AFTER;
    assert_eq!(state(None, None, now), "none");
    assert_eq!(state(Some(false), Some(now - LATE_AFTER), now), "ok");
    assert_eq!(state(Some(false), Some(now - LATE_AFTER - 1), now), "late");
    assert_eq!(state(Some(true), Some(now), now), "failed");
    assert_eq!(state(Some(true), None, now), "failed");
}
