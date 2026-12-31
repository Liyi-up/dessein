use crate::{agents, connections::{Connections, Route}, gateway, host};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{AppHandle, Manager};

struct Job {
    id: String,
    stopped: Arc<AtomicBool>,
}

#[derive(Default)]
pub struct Jobs(Mutex<Option<Job>>);

impl Jobs {
    pub fn stop(&self, id: Option<&str>) {
        let mut slot = self.0.lock().unwrap();
        if slot
            .as_ref()
            .is_some_and(|job| id.is_none_or(|id| id == job.id))
        {
            if let Some(job) = slot.take() {
                job.stopped.store(true, Ordering::Release)
            }
        }
    }
}

#[tauri::command]
pub fn cancel(app: AppHandle, id: String) {
    app.state::<Jobs>().stop(Some(&id));
}

#[tauri::command]
pub async fn optimize(app: AppHandle, id: String, draft: String, expected: String, once: bool, reference: Option<String>) -> Result<host::Outcome, String> {
    if uuid::Uuid::parse_str(&id).is_err() || draft.trim().is_empty() {
        return Err("请先写下想法。".into());
    }
    if draft.len() > 64 * 1024 {
        return Err("原文超过 64 KB，请分段优化。".into());
    }
    let input = crate::methods::Input::new(draft, reference)?;
    let (route, endpoint) = app.state::<Connections>().resolve(&expected, once)?;
    let stopped = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<Jobs>();
        let mut slot = state.0.lock().unwrap();
        if slot.is_some() {
            return Err("上一条请求仍在处理中。".into());
        }
        *slot = Some(Job {
            id: id.clone(),
            stopped: stopped.clone(),
        });
    }
    let result = match (route, endpoint) {
        (Route::Api, Some((config, secret))) => gateway::rewrite(&config, &secret, &input, &stopped).await,
        (Route::Codex | Route::Claude, _) => tauri::async_runtime::spawn_blocking(move ||
            if route == Route::Codex { host::rewrite(input, stopped) } else { agents::claude(&input, &stopped) }
        ).await.unwrap_or_else(|_| Err("宿主连接意外结束。".into())),
        _ => Err("网关尚未启用。".into()),
    };
    app.state::<Jobs>().stop(Some(&id));
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn late_completion_cannot_release_the_next_job() {
        let jobs = Jobs::default();
        let first = Arc::new(AtomicBool::new(false));
        *jobs.0.lock().unwrap() = Some(Job {
            id: "first".into(),
            stopped: first.clone(),
        });
        jobs.stop(Some("first"));
        assert!(first.load(Ordering::Acquire));
        let second = Arc::new(AtomicBool::new(false));
        *jobs.0.lock().unwrap() = Some(Job {
            id: "second".into(),
            stopped: second.clone(),
        });
        jobs.stop(Some("first"));
        assert_eq!(jobs.0.lock().unwrap().as_ref().unwrap().id, "second");
        assert!(!second.load(Ordering::Acquire));
        jobs.stop(None);
        assert!(second.load(Ordering::Acquire));
    }
}
