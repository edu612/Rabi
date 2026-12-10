use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

const FIVE_HOURS: u64 = 5 * 60;
const SEVEN_DAYS: u64 = 7 * 24 * 60;

#[derive(Default, Deserialize, Serialize)]
#[serde(transparent)]
pub struct UsageLog(BTreeMap<u64, UsageBucket>);

#[derive(Default, Deserialize, Serialize)]
struct UsageBucket {
    replies: u64,
    tokens: Option<u64>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageSummary {
    five_hour_replies: u64,
    seven_day_replies: u64,
    seven_day_tokens: Option<u64>,
}

impl UsageLog {
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub fn record_reply(&mut self, timestamp: u64, tokens: Option<u64>) {
        let minute = timestamp / 60;
        self.0
            .retain(|at, _| *at >= minute.saturating_sub(SEVEN_DAYS - 1));
        let bucket = self.0.entry(minute).or_default();
        bucket.replies = bucket.replies.saturating_add(1);
        if let Some(tokens) = tokens {
            bucket.tokens = Some(bucket.tokens.unwrap_or(0).saturating_add(tokens));
        }
    }

    pub fn summary(&self, timestamp: u64) -> UsageSummary {
        let minute = timestamp / 60;
        let mut result = UsageSummary::default();
        for (at, bucket) in self.0.range(minute.saturating_sub(SEVEN_DAYS - 1)..=minute) {
            result.seven_day_replies = result.seven_day_replies.saturating_add(bucket.replies);
            if minute - at < FIVE_HOURS {
                result.five_hour_replies = result.five_hour_replies.saturating_add(bucket.replies);
            }
            if let Some(tokens) = bucket.tokens {
                result.seven_day_tokens =
                    Some(result.seven_day_tokens.unwrap_or(0).saturating_add(tokens));
            }
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn usage_windows_age_out_and_missing_tokens_stay_unknown() {
        let now = SEVEN_DAYS * 120;
        let mut log = UsageLog::default();
        log.record_reply(now - SEVEN_DAYS * 60, Some(100));
        log.record_reply(now - FIVE_HOURS * 60, Some(12));
        log.record_reply(now, None);
        log.record_reply(now, Some(5));
        let summary = log.summary(now);
        assert_eq!(summary.five_hour_replies, 2);
        assert_eq!(summary.seven_day_replies, 3);
        assert_eq!(summary.seven_day_tokens, Some(17));

        let later = now + SEVEN_DAYS * 60;
        log.record_reply(later, None);
        let summary = log.summary(later);
        assert_eq!(summary.five_hour_replies, 1);
        assert_eq!(summary.seven_day_replies, 1);
        assert_eq!(summary.seven_day_tokens, None);
        assert_eq!(log.0.len(), 1);
    }
}
