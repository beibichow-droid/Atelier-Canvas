use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

const STORAGE_VERSION: u32 = 2;
const LOOP_INTERVAL: Duration = Duration::from_secs(5);
const WATCH_INTERVAL_MS: u64 = 8_000;
const MAX_TRIGGERS: usize = 24;
const MAX_PENDING_EVENTS: usize = 64;
const MAX_FILES: usize = 80;
const MIN_SCHEDULE_MINUTES: u64 = 5;
const EVENT_CLAIM_MS: u64 = 90_000;
const PROCESS_LOCK_STALE_MS: u64 = 30_000;
const PROCESS_LOCK_RETRIES: usize = 200;
const MAX_RECEIPTS: usize = 256;
const REQUIRED_STABLE_SCANS: u8 = 2;
const EVENT_NAME: &str = "production-trigger-fired";

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TriggerFileEntry {
    pub name: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified_at: Option<u64>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct StableFileCandidate {
    file: TriggerFileEntry,
    confirmations: u8,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionTrigger {
    pub id: String,
    pub kind: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recipe_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub every_minutes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_fired_at: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_fingerprint: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pending_files: Option<Vec<TriggerFileEntry>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_imported_files: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_run_status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_started_at: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_completed_at: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_fire_key: Option<String>,
    #[serde(default)]
    pub created_at: u64,
    #[serde(default)]
    pub updated_at: u64,
    #[serde(default, skip_serializing_if = "is_zero")]
    retry_after: u64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    stability_candidates: Vec<StableFileCandidate>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TriggerSyncInput {
    #[serde(default = "default_true")]
    pub notify_on_failure: bool,
    #[serde(default)]
    pub items: Vec<ProductionTrigger>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionTriggerEvent {
    pub event_id: String,
    pub fire_key: String,
    pub trigger_id: String,
    pub kind: String,
    pub recipe_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder_path: Option<String>,
    #[serde(default)]
    pub files: Vec<TriggerFileEntry>,
    pub detected_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    claimed_by: Option<String>,
    #[serde(default, skip_serializing_if = "is_zero")]
    claim_until: u64,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct TriggerReceipt {
    fire_key: String,
    event_id: String,
    trigger_id: String,
    status: String,
    started_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    completed_at: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionTriggerRuntimeSnapshot {
    pub engine: String,
    pub notify_on_failure: bool,
    pub items: Vec<ProductionTrigger>,
    pub pending_events: Vec<ProductionTriggerEvent>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct PersistedRuntime {
    #[serde(default)]
    version: u32,
    #[serde(default = "default_true")]
    notify_on_failure: bool,
    #[serde(default)]
    items: Vec<ProductionTrigger>,
    #[serde(default)]
    pending_events: Vec<ProductionTriggerEvent>,
    #[serde(default)]
    receipts: Vec<TriggerReceipt>,
    #[serde(default)]
    last_watch_scan_at: u64,
}

impl Default for PersistedRuntime {
    fn default() -> Self {
        Self {
            version: STORAGE_VERSION,
            notify_on_failure: true,
            items: Vec::new(),
            pending_events: Vec::new(),
            receipts: Vec::new(),
            last_watch_scan_at: 0,
        }
    }
}

#[derive(Clone)]
pub struct ProductionTriggerRuntimeState {
    inner: Arc<Mutex<PersistedRuntime>>,
    storage_path: Option<PathBuf>,
    lock_path: Option<PathBuf>,
}

struct RuntimeProcessLock {
    path: PathBuf,
    token: String,
}

impl Drop for RuntimeProcessLock {
    fn drop(&mut self) {
        if fs::read_to_string(&self.path).ok().as_deref() == Some(self.token.as_str()) {
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn default_true() -> bool {
    true
}

fn is_zero(value: &u64) -> bool {
    *value == 0
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn lock_timestamp(body: &str) -> u64 {
    body.rsplit(':')
        .next()
        .and_then(|value| value.parse().ok())
        .unwrap_or(0)
}

fn acquire_process_lock(path: &Path) -> Result<RuntimeProcessLock, String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("创建自动触发锁目录失败: {error}"))?;
    }
    for _ in 0..PROCESS_LOCK_RETRIES {
        let timestamp = now_ms();
        let token = format!(
            "{}:{}:{}",
            std::process::id(),
            uuid::Uuid::new_v4(),
            timestamp
        );
        match OpenOptions::new().write(true).create_new(true).open(path) {
            Ok(mut file) => {
                file.write_all(token.as_bytes())
                    .map_err(|error| format!("写入自动触发进程锁失败: {error}"))?;
                let _ = file.sync_all();
                return Ok(RuntimeProcessLock {
                    path: path.to_path_buf(),
                    token,
                });
            }
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {
                let stale = fs::read_to_string(path)
                    .ok()
                    .and_then(|body| {
                        let written_at = lock_timestamp(&body);
                        (written_at > 0)
                            .then(|| timestamp.saturating_sub(written_at) > PROCESS_LOCK_STALE_MS)
                    })
                    .unwrap_or_else(|| {
                        fs::metadata(path)
                            .ok()
                            .and_then(|metadata| metadata.modified().ok())
                            .and_then(|modified| modified.elapsed().ok())
                            .is_some_and(|elapsed| {
                                elapsed.as_millis() as u64 > PROCESS_LOCK_STALE_MS
                            })
                    });
                if stale {
                    let _ = fs::remove_file(path);
                    continue;
                }
                thread::sleep(Duration::from_millis(10));
            }
            Err(error) => return Err(format!("获取自动触发进程锁失败: {error}")),
        }
    }
    Err("自动触发状态正被另一个窗口更新，请稍后重试".to_string())
}

fn text(value: &str, max_chars: usize) -> String {
    value.trim().chars().take(max_chars).collect()
}

fn normalize_file(mut file: TriggerFileEntry) -> Option<TriggerFileEntry> {
    file.name = text(&file.name, 320);
    if file.name.is_empty() {
        return None;
    }
    file.kind = classify_file(&file.name)?.to_string();
    Some(file)
}

fn normalize_trigger(mut trigger: ProductionTrigger, timestamp: u64) -> Option<ProductionTrigger> {
    trigger.id = text(&trigger.id, 80);
    if trigger.id.is_empty()
        || !matches!(
            trigger.kind.as_str(),
            "schedule" | "watch_folder" | "notify_failure"
        )
    {
        return None;
    }
    trigger.recipe_id = trigger
        .recipe_id
        .map(|value| text(&value, 80))
        .filter(|value| !value.is_empty());
    trigger.folder_path = trigger
        .folder_path
        .map(|value| text(&value, 400))
        .filter(|value| !value.is_empty());
    trigger.every_minutes = if trigger.kind == "schedule" {
        Some(
            trigger
                .every_minutes
                .unwrap_or(30)
                .clamp(MIN_SCHEDULE_MINUTES, 24 * 60),
        )
    } else {
        None
    };
    trigger.created_at = if trigger.created_at > 0 {
        trigger.created_at
    } else {
        timestamp
    };
    trigger.updated_at = if trigger.updated_at > 0 {
        trigger.updated_at
    } else {
        timestamp
    };
    trigger.pending_files = trigger.pending_files.take().and_then(|files| {
        let mut seen = HashSet::new();
        let normalized: Vec<_> = files
            .into_iter()
            .filter_map(normalize_file)
            .filter(|file| seen.insert(file.name.to_lowercase()))
            .take(MAX_FILES)
            .collect();
        (!normalized.is_empty()).then_some(normalized)
    });
    trigger.last_imported_files = trigger.last_imported_files.take().and_then(|files| {
        let normalized: Vec<_> = files
            .into_iter()
            .map(|value| text(&value, 320))
            .filter(|value| !value.is_empty())
            .take(8)
            .collect();
        (!normalized.is_empty()).then_some(normalized)
    });
    trigger.last_error = trigger
        .last_error
        .map(|value| text(&value, 240))
        .filter(|value| !value.is_empty());
    trigger.last_run_status = trigger
        .last_run_status
        .map(|value| text(&value, 24))
        .filter(|value| {
            matches!(
                value.as_str(),
                "running" | "success" | "failed" | "interrupted"
            )
        });
    trigger.last_fire_key = trigger
        .last_fire_key
        .map(|value| text(&value, 240))
        .filter(|value| !value.is_empty());
    trigger.stability_candidates = trigger
        .stability_candidates
        .into_iter()
        .filter_map(|mut candidate| {
            candidate.file = normalize_file(candidate.file)?;
            candidate.confirmations = candidate.confirmations.min(REQUIRED_STABLE_SCANS);
            Some(candidate)
        })
        .take(MAX_FILES)
        .collect();
    Some(trigger)
}

impl ProductionTriggerRuntimeState {
    pub fn new(app: &AppHandle) -> Self {
        let storage_path = app.path().app_data_dir().ok().map(|dir| {
            dir.join("production-triggers")
                .join("desktop-runtime-v1.json")
        });
        let lock_path = storage_path
            .as_ref()
            .map(|path| path.with_extension("json.lock"));
        let mut data = storage_path
            .as_deref()
            .and_then(load_runtime)
            .unwrap_or_default();
        data.version = STORAGE_VERSION;
        data.items.truncate(MAX_TRIGGERS);
        data.pending_events.truncate(MAX_PENDING_EVENTS);
        if data.receipts.len() > MAX_RECEIPTS {
            let excess = data.receipts.len() - MAX_RECEIPTS;
            data.receipts.drain(0..excess);
        }
        Self {
            inner: Arc::new(Mutex::new(data)),
            storage_path,
            lock_path,
        }
    }

    fn snapshot(&self, data: &PersistedRuntime) -> ProductionTriggerRuntimeSnapshot {
        ProductionTriggerRuntimeSnapshot {
            engine: "tauri-background".to_string(),
            notify_on_failure: data.notify_on_failure,
            items: data.items.clone(),
            pending_events: data.pending_events.clone(),
        }
    }

    fn snapshot_with_pending(
        &self,
        data: &PersistedRuntime,
        pending_events: Vec<ProductionTriggerEvent>,
    ) -> ProductionTriggerRuntimeSnapshot {
        ProductionTriggerRuntimeSnapshot {
            engine: "tauri-background".to_string(),
            notify_on_failure: data.notify_on_failure,
            items: data.items.clone(),
            pending_events,
        }
    }

    fn persist(&self, data: &PersistedRuntime) -> Result<(), String> {
        let Some(path) = self.storage_path.as_deref() else {
            return Err("无法定位桌面应用数据目录".to_string());
        };
        persist_runtime(path, data)
    }

    fn process_lock(&self) -> Result<RuntimeProcessLock, String> {
        let Some(path) = self.lock_path.as_deref() else {
            return Err("无法定位桌面自动触发锁文件".to_string());
        };
        acquire_process_lock(path)
    }

    fn reload(&self, data: &mut PersistedRuntime) {
        if let Some(fresh) = self.storage_path.as_deref().and_then(load_runtime) {
            *data = fresh;
        }
    }
}

fn load_runtime(path: &Path) -> Option<PersistedRuntime> {
    let body = fs::read_to_string(path).ok()?;
    let mut data: PersistedRuntime = serde_json::from_str(&body).ok()?;
    let timestamp = now_ms();
    data.items = data
        .items
        .into_iter()
        .filter_map(|item| normalize_trigger(item, timestamp))
        .take(MAX_TRIGGERS)
        .collect();
    let ids: HashSet<_> = data.items.iter().map(|item| item.id.as_str()).collect();
    data.pending_events
        .retain(|event| ids.contains(event.trigger_id.as_str()));
    data.pending_events.truncate(MAX_PENDING_EVENTS);
    data.receipts.retain(|receipt| {
        ids.contains(receipt.trigger_id.as_str())
            && !receipt.fire_key.is_empty()
            && matches!(receipt.status.as_str(), "started" | "success" | "failed")
    });
    if data.receipts.len() > MAX_RECEIPTS {
        let excess = data.receipts.len() - MAX_RECEIPTS;
        data.receipts.drain(0..excess);
    }
    Some(data)
}

fn persist_runtime(path: &Path, data: &PersistedRuntime) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("创建自动触发数据目录失败: {error}"))?;
    }
    let body = serde_json::to_vec_pretty(data)
        .map_err(|error| format!("序列化自动触发状态失败: {error}"))?;
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, body).map_err(|error| format!("写入自动触发状态失败: {error}"))?;
    if let Err(first) = fs::rename(&temp, path) {
        let _ = fs::remove_file(path);
        fs::rename(&temp, path)
            .map_err(|second| format!("替换自动触发状态失败: {first}; {second}"))?;
    }
    Ok(())
}

fn merge_frontend_snapshot(data: &mut PersistedRuntime, snapshot: TriggerSyncInput) {
    let timestamp = now_ms();
    let mut previous: HashMap<String, ProductionTrigger> = data
        .items
        .drain(..)
        .map(|item| (item.id.clone(), item))
        .collect();
    data.notify_on_failure = snapshot.notify_on_failure;
    data.items = snapshot
        .items
        .into_iter()
        .filter_map(|incoming| normalize_trigger(incoming, timestamp))
        .take(MAX_TRIGGERS)
        .map(|mut incoming| {
            if let Some(existing) = previous.remove(&incoming.id) {
                let folder_changed = existing.folder_path != incoming.folder_path;
                if !folder_changed {
                    incoming.last_fingerprint = existing.last_fingerprint;
                    incoming.pending_files = existing.pending_files;
                    incoming.stability_candidates = existing.stability_candidates;
                } else {
                    incoming.last_fingerprint = None;
                    incoming.pending_files = None;
                    incoming.stability_candidates.clear();
                }
                incoming.last_fired_at = existing.last_fired_at.or(incoming.last_fired_at);
                incoming.last_imported_files = existing.last_imported_files;
                incoming.last_error = existing.last_error;
                incoming.last_run_status = existing.last_run_status;
                incoming.last_started_at = existing.last_started_at;
                incoming.last_completed_at = existing.last_completed_at;
                incoming.last_fire_key = existing.last_fire_key;
                incoming.retry_after = existing.retry_after;
            }
            incoming
        })
        .collect();
    let active: HashMap<_, _> = data
        .items
        .iter()
        .map(|item| (item.id.as_str(), item))
        .collect();
    data.pending_events.retain(|event| {
        let Some(trigger) = active.get(event.trigger_id.as_str()) else {
            return false;
        };
        trigger.enabled
            && trigger.kind == event.kind
            && trigger.recipe_id.as_deref() == Some(event.recipe_id.as_str())
            && (event.kind != "watch_folder" || trigger.folder_path == event.folder_path)
    });
}

fn receipt_index(data: &PersistedRuntime, fire_key: &str) -> Option<usize> {
    data.receipts
        .iter()
        .position(|receipt| receipt.fire_key == fire_key)
}

fn remember_started(data: &mut PersistedRuntime, event: &ProductionTriggerEvent, timestamp: u64) {
    if let Some(index) = receipt_index(data, &event.fire_key) {
        let receipt = &mut data.receipts[index];
        receipt.event_id = event.event_id.clone();
        receipt.status = "started".to_string();
        receipt.started_at = timestamp;
        receipt.completed_at = None;
        receipt.error = None;
    } else {
        data.receipts.push(TriggerReceipt {
            fire_key: event.fire_key.clone(),
            event_id: event.event_id.clone(),
            trigger_id: event.trigger_id.clone(),
            status: "started".to_string(),
            started_at: timestamp,
            completed_at: None,
            error: None,
        });
    }
    if data.receipts.len() > MAX_RECEIPTS {
        let excess = data.receipts.len() - MAX_RECEIPTS;
        data.receipts.drain(0..excess);
    }
}

fn remember_completed(
    data: &mut PersistedRuntime,
    event: &ProductionTriggerEvent,
    success: bool,
    timestamp: u64,
    error: Option<String>,
) {
    if receipt_index(data, &event.fire_key).is_none() {
        remember_started(data, event, timestamp);
    }
    if let Some(index) = receipt_index(data, &event.fire_key) {
        let receipt = &mut data.receipts[index];
        receipt.status = if success { "success" } else { "failed" }.to_string();
        receipt.completed_at = Some(timestamp);
        receipt.error = error;
    }
}

fn mark_interrupted_receipts(data: &mut PersistedRuntime, timestamp: u64) -> bool {
    let mut interrupted = Vec::new();
    for event in &data.pending_events {
        let expired = event.claimed_by.is_some() && event.claim_until <= timestamp;
        let started = receipt_index(data, &event.fire_key)
            .is_some_and(|index| data.receipts[index].status == "started");
        if expired && started {
            interrupted.push((
                event.event_id.clone(),
                event.trigger_id.clone(),
                event.fire_key.clone(),
            ));
        }
    }
    if interrupted.is_empty() {
        return false;
    }
    let interrupted_ids: HashSet<_> = interrupted.iter().map(|row| row.0.as_str()).collect();
    data.pending_events
        .retain(|event| !interrupted_ids.contains(event.event_id.as_str()));
    for (_, trigger_id, fire_key) in interrupted {
        if let Some(trigger) = data.items.iter_mut().find(|item| item.id == trigger_id) {
            trigger.last_run_status = Some("interrupted".to_string());
            trigger.last_completed_at = Some(timestamp);
            trigger.last_fire_key = Some(fire_key);
            trigger.last_error = Some("上次自动运行被意外中断，请点击立即运行重试".to_string());
            trigger.updated_at = timestamp;
            trigger.retry_after = 0;
        }
    }
    true
}

#[tauri::command]
pub fn production_trigger_runtime_sync(
    state: State<'_, ProductionTriggerRuntimeState>,
    snapshot: TriggerSyncInput,
) -> Result<ProductionTriggerRuntimeSnapshot, String> {
    let _process_lock = state.process_lock()?;
    let mut data = state
        .inner
        .lock()
        .map_err(|error| format!("自动触发状态锁定失败: {error}"))?;
    state.reload(&mut data);
    merge_frontend_snapshot(&mut data, snapshot);
    data.version = STORAGE_VERSION;
    state.persist(&data)?;
    Ok(state.snapshot(&data))
}

#[tauri::command]
pub fn production_trigger_runtime_take_pending(
    state: State<'_, ProductionTriggerRuntimeState>,
    consumer_id: String,
) -> Result<ProductionTriggerRuntimeSnapshot, String> {
    let consumer_id = text(&consumer_id, 120);
    if consumer_id.is_empty() {
        return Err("缺少自动触发窗口标识".to_string());
    }
    let _process_lock = state.process_lock()?;
    let mut data = state
        .inner
        .lock()
        .map_err(|error| format!("自动触发状态锁定失败: {error}"))?;
    state.reload(&mut data);
    let timestamp = now_ms();
    let mut dirty = mark_interrupted_receipts(&mut data, timestamp);
    let completed_keys: HashSet<_> = data
        .receipts
        .iter()
        .filter(|receipt| receipt.status == "success" || receipt.status == "failed")
        .map(|receipt| receipt.fire_key.clone())
        .collect();
    let before = data.pending_events.len();
    data.pending_events
        .retain(|event| !completed_keys.contains(&event.fire_key));
    dirty |= before != data.pending_events.len();

    let event_index = data.pending_events.iter().position(|event| {
        event.claimed_by.as_deref() == Some(consumer_id.as_str()) || event.claimed_by.is_none()
    });
    let selected = if let Some(index) = event_index {
        let newly_claimed = data.pending_events[index].claimed_by.is_none();
        data.pending_events[index].claimed_by = Some(consumer_id.clone());
        data.pending_events[index].claim_until = timestamp.saturating_add(EVENT_CLAIM_MS);
        let event = data.pending_events[index].clone();
        if newly_claimed {
            remember_started(&mut data, &event, timestamp);
            if let Some(trigger) = data
                .items
                .iter_mut()
                .find(|item| item.id == event.trigger_id)
            {
                trigger.last_run_status = Some("running".to_string());
                trigger.last_started_at = Some(timestamp);
                trigger.last_completed_at = None;
                trigger.last_fire_key = Some(event.fire_key.clone());
                trigger.last_error = None;
                trigger.updated_at = timestamp;
            }
        }
        dirty = true;
        vec![event]
    } else {
        Vec::new()
    };
    if dirty {
        state.persist(&data)?;
    }
    Ok(state.snapshot_with_pending(&data, selected))
}

#[tauri::command]
pub fn production_trigger_runtime_renew(
    state: State<'_, ProductionTriggerRuntimeState>,
    event_id: String,
    consumer_id: String,
) -> Result<bool, String> {
    let event_id = text(&event_id, 120);
    let consumer_id = text(&consumer_id, 120);
    let _process_lock = state.process_lock()?;
    let mut data = state
        .inner
        .lock()
        .map_err(|error| format!("自动触发状态锁定失败: {error}"))?;
    state.reload(&mut data);
    let Some(event) = data.pending_events.iter_mut().find(|event| {
        event.event_id == event_id && event.claimed_by.as_deref() == Some(consumer_id.as_str())
    }) else {
        return Ok(false);
    };
    event.claim_until = now_ms().saturating_add(EVENT_CLAIM_MS);
    state.persist(&data)?;
    Ok(true)
}

#[tauri::command]
pub fn production_trigger_runtime_ack(
    state: State<'_, ProductionTriggerRuntimeState>,
    event_id: String,
    consumer_id: String,
    success: bool,
    consumed_files: Option<Vec<String>>,
    error: Option<String>,
) -> Result<ProductionTriggerRuntimeSnapshot, String> {
    let consumer_id = text(&consumer_id, 120);
    let _process_lock = state.process_lock()?;
    let mut data = state
        .inner
        .lock()
        .map_err(|lock_error| format!("自动触发状态锁定失败: {lock_error}"))?;
    state.reload(&mut data);
    let Some(event_index) = data.pending_events.iter().position(|event| {
        event.event_id == event_id && event.claimed_by.as_deref() == Some(consumer_id.as_str())
    }) else {
        return Ok(state.snapshot(&data));
    };
    let event = data.pending_events.remove(event_index);
    let timestamp = now_ms();
    let completion_error = (!success)
        .then(|| {
            error
                .as_deref()
                .map(|value| text(value, 240))
                .filter(|value| !value.is_empty())
        })
        .flatten()
        .or_else(|| (!success).then(|| "自动生产失败".to_string()));
    remember_completed(
        &mut data,
        &event,
        success,
        timestamp,
        completion_error.clone(),
    );
    if let Some(trigger) = data
        .items
        .iter_mut()
        .find(|item| item.id == event.trigger_id)
    {
        trigger.last_run_status = Some(if success { "success" } else { "failed" }.to_string());
        trigger.last_completed_at = Some(timestamp);
        trigger.last_fire_key = Some(event.fire_key.clone());
        if success {
            trigger.last_fired_at = Some(timestamp);
            trigger.last_error = None;
            trigger.retry_after = 0;
            if trigger.kind == "watch_folder" {
                let consumed: HashSet<_> = consumed_files
                    .unwrap_or_default()
                    .into_iter()
                    .map(|name| name.to_lowercase())
                    .collect();
                trigger.last_imported_files = (!consumed.is_empty()).then(|| {
                    event
                        .files
                        .iter()
                        .filter(|file| consumed.contains(&file.name.to_lowercase()))
                        .map(|file| file.name.clone())
                        .take(8)
                        .collect()
                });
                let remaining: Vec<_> = trigger
                    .pending_files
                    .take()
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|file| !consumed.contains(&file.name.to_lowercase()))
                    .collect();
                trigger.pending_files = (!remaining.is_empty()).then_some(remaining);
            }
        } else {
            trigger.last_error = completion_error;
            // 失败回执会阻止同一 fireKey 自动重复提交；用户可通过“立即运行”显式重试。
            trigger.retry_after = 0;
            // 定时任务失败后从本次尝试重新计时，避免同一到期点反复触发，下一周期仍可正常运行。
            if trigger.kind == "schedule" {
                trigger.last_fired_at = Some(timestamp);
            }
        }
        trigger.updated_at = timestamp;
    }
    state.persist(&data)?;
    Ok(state.snapshot(&data))
}

#[tauri::command]
pub fn production_trigger_runtime_run_now(
    app: AppHandle,
    state: State<'_, ProductionTriggerRuntimeState>,
    trigger_id: String,
) -> Result<ProductionTriggerRuntimeSnapshot, String> {
    let trigger_id = text(&trigger_id, 80);
    let process_lock = state.process_lock()?;
    let mut data = state
        .inner
        .lock()
        .map_err(|error| format!("自动触发状态锁定失败: {error}"))?;
    state.reload(&mut data);
    let timestamp = now_ms();
    let _ = mark_interrupted_receipts(&mut data, timestamp);
    let trigger = data
        .items
        .iter()
        .find(|item| item.id == trigger_id)
        .cloned()
        .ok_or_else(|| "自动任务不存在".to_string())?;
    if !trigger.enabled {
        return Err("自动任务已暂停，请先启用".to_string());
    }
    if trigger.recipe_id.as_deref().unwrap_or_default().is_empty() {
        return Err("自动任务没有绑定常用流程".to_string());
    }
    if data
        .pending_events
        .iter()
        .any(|event| event.trigger_id == trigger.id)
    {
        return Err("这个自动任务已经在等待或运行".to_string());
    }
    if data.pending_events.len() >= MAX_PENDING_EVENTS {
        return Err("自动任务队列已满，请稍后重试".to_string());
    }

    let nonce = uuid::Uuid::new_v4().to_string();
    let files = if trigger.kind == "watch_folder" {
        let files = trigger.pending_files.clone().unwrap_or_default();
        if files.is_empty() {
            return Err("监视文件夹里还没有已稳定的新素材".to_string());
        }
        files
    } else {
        Vec::new()
    };
    let event = ProductionTriggerEvent {
        event_id: uuid::Uuid::new_v4().to_string(),
        fire_key: format!("manual:{}:{}", trigger.id, nonce),
        trigger_id: trigger.id.clone(),
        kind: trigger.kind.clone(),
        recipe_id: trigger.recipe_id.unwrap_or_default(),
        folder_path: trigger.folder_path.clone(),
        files,
        detected_at: timestamp,
        claimed_by: None,
        claim_until: 0,
    };
    data.pending_events.push(event.clone());
    data.version = STORAGE_VERSION;
    state.persist(&data)?;
    let snapshot = state.snapshot(&data);
    drop(data);
    drop(process_lock);
    app.emit(EVENT_NAME, &event)
        .map_err(|error| format!("唤醒自动任务失败: {error}"))?;
    Ok(snapshot)
}

pub fn start(app: AppHandle, state: ProductionTriggerRuntimeState) {
    tauri::async_runtime::spawn(async move {
        log::info!("[production_trigger] desktop background runtime started");
        loop {
            let app_handle = app.clone();
            let runtime_state = state.clone();
            let tick_result =
                tauri::async_runtime::spawn_blocking(move || tick(&app_handle, &runtime_state))
                    .await;
            match tick_result {
                Ok(Ok(())) => {}
                Ok(Err(error)) => log::warn!("[production_trigger] tick failed: {error}"),
                Err(error) => log::warn!("[production_trigger] tick task failed: {error}"),
            }
            tokio::time::sleep(LOOP_INTERVAL).await;
        }
    });
}

fn tick(app: &AppHandle, state: &ProductionTriggerRuntimeState) -> Result<(), String> {
    let timestamp = now_ms();
    let mut emitted = Vec::new();
    let process_lock = state.process_lock()?;
    {
        let mut data = state
            .inner
            .lock()
            .map_err(|error| format!("自动触发状态锁定失败: {error}"))?;
        state.reload(&mut data);
        let mut dirty = mark_interrupted_receipts(&mut data, timestamp);
        let scan_watches = timestamp.saturating_sub(data.last_watch_scan_at) >= WATCH_INTERVAL_MS;
        let pending_trigger_ids: HashSet<String> = data
            .pending_events
            .iter()
            .map(|event| event.trigger_id.clone())
            .collect();
        let receipt_keys: HashSet<String> = data
            .receipts
            .iter()
            .map(|receipt| receipt.fire_key.clone())
            .collect();

        for trigger in &mut data.items {
            if !trigger.enabled || trigger.recipe_id.as_deref().unwrap_or("").is_empty() {
                continue;
            }
            if trigger.kind == "watch_folder" && scan_watches {
                dirty |= scan_watch_trigger(trigger);
            }
            if pending_trigger_ids.contains(&trigger.id) || trigger.retry_after > timestamp {
                continue;
            }
            let event = if trigger.kind == "schedule" && schedule_due(trigger, timestamp) {
                Some(schedule_event(trigger, timestamp))
            } else if trigger.kind == "watch_folder"
                && trigger
                    .pending_files
                    .as_ref()
                    .is_some_and(|files| !files.is_empty())
            {
                Some(watch_event(trigger, timestamp))
            } else {
                None
            };
            if let Some(event) = event {
                emitted.push(event);
            }
        }
        if scan_watches {
            data.last_watch_scan_at = timestamp;
        }
        let mut accepted = Vec::new();
        for event in emitted {
            if data.pending_events.len() >= MAX_PENDING_EVENTS {
                break;
            }
            if receipt_keys.contains(&event.fire_key)
                || data
                    .pending_events
                    .iter()
                    .any(|pending| pending.fire_key == event.fire_key)
            {
                continue;
            }
            data.pending_events.push(event.clone());
            accepted.push(event);
        }
        emitted = accepted;
        if !emitted.is_empty() {
            dirty = true;
        }
        if dirty {
            data.version = STORAGE_VERSION;
            state.persist(&data)?;
        }
    }
    drop(process_lock);
    for event in emitted {
        if let Err(error) = app.emit(EVENT_NAME, &event) {
            log::warn!(
                "[production_trigger] could not emit {} for {}: {}",
                event.event_id,
                event.trigger_id,
                error
            );
        }
    }
    Ok(())
}

fn schedule_due(trigger: &ProductionTrigger, timestamp: u64) -> bool {
    let interval = trigger
        .every_minutes
        .unwrap_or(30)
        .clamp(MIN_SCHEDULE_MINUTES, 24 * 60)
        .saturating_mul(60_000);
    let last = trigger.last_fired_at.unwrap_or_else(|| {
        if trigger.created_at > 0 {
            trigger.created_at
        } else {
            timestamp
        }
    });
    timestamp.saturating_sub(last) >= interval
}

fn schedule_event(trigger: &ProductionTrigger, timestamp: u64) -> ProductionTriggerEvent {
    let interval = trigger
        .every_minutes
        .unwrap_or(30)
        .clamp(MIN_SCHEDULE_MINUTES, 24 * 60)
        .saturating_mul(60_000);
    let due_at = trigger
        .last_fired_at
        .unwrap_or(trigger.created_at)
        .saturating_add(interval);
    ProductionTriggerEvent {
        event_id: uuid::Uuid::new_v4().to_string(),
        fire_key: format!("schedule:{}:{}", trigger.id, due_at),
        trigger_id: trigger.id.clone(),
        kind: trigger.kind.clone(),
        recipe_id: trigger.recipe_id.clone().unwrap_or_default(),
        folder_path: None,
        files: Vec::new(),
        detected_at: timestamp,
        claimed_by: None,
        claim_until: 0,
    }
}

fn watch_event(trigger: &ProductionTrigger, timestamp: u64) -> ProductionTriggerEvent {
    let files = trigger.pending_files.clone().unwrap_or_default();
    let fingerprint = trigger.last_fingerprint.as_deref().unwrap_or_default();
    let hash = Sha256::digest(fingerprint.as_bytes());
    ProductionTriggerEvent {
        event_id: uuid::Uuid::new_v4().to_string(),
        fire_key: format!("watch:{}:{:x}", trigger.id, hash),
        trigger_id: trigger.id.clone(),
        kind: trigger.kind.clone(),
        recipe_id: trigger.recipe_id.clone().unwrap_or_default(),
        folder_path: trigger.folder_path.clone(),
        files,
        detected_at: timestamp,
        claimed_by: None,
        claim_until: 0,
    }
}

fn same_file_revision(left: &TriggerFileEntry, right: &TriggerFileEntry) -> bool {
    left.name.eq_ignore_ascii_case(&right.name)
        && left.size == right.size
        && left.modified_at == right.modified_at
}

fn collect_stable_files(
    trigger: &mut ProductionTrigger,
    changed: Vec<TriggerFileEntry>,
    available: &[TriggerFileEntry],
) -> Vec<TriggerFileEntry> {
    let changed_names: HashSet<_> = changed
        .iter()
        .map(|file| file.name.to_lowercase())
        .collect();
    if !changed_names.is_empty() {
        trigger.pending_files = trigger.pending_files.take().and_then(|pending| {
            let remaining: Vec<_> = pending
                .into_iter()
                .filter(|file| !changed_names.contains(&file.name.to_lowercase()))
                .collect();
            (!remaining.is_empty()).then_some(remaining)
        });
    }

    let available_by_name: HashMap<_, _> = available
        .iter()
        .map(|file| (file.name.to_lowercase(), file))
        .collect();
    let mut candidates: HashMap<String, StableFileCandidate> = trigger
        .stability_candidates
        .drain(..)
        .filter(|candidate| available_by_name.contains_key(&candidate.file.name.to_lowercase()))
        .map(|candidate| (candidate.file.name.to_lowercase(), candidate))
        .collect();

    for file in changed {
        let key = file.name.to_lowercase();
        match candidates.get_mut(&key) {
            Some(candidate) if same_file_revision(&candidate.file, &file) => {}
            Some(candidate) => {
                candidate.file = file;
                candidate.confirmations = 1;
            }
            None => {
                candidates.insert(
                    key,
                    StableFileCandidate {
                        file,
                        confirmations: 1,
                    },
                );
            }
        }
    }

    let mut stable = Vec::new();
    let keys: Vec<_> = candidates.keys().cloned().collect();
    for key in keys {
        let Some(current) = available_by_name.get(&key) else {
            candidates.remove(&key);
            continue;
        };
        let Some(candidate) = candidates.get_mut(&key) else {
            continue;
        };
        if changed_names.contains(&key) {
            // 本轮刚发现或仍在变化，只记为第一次观察；下一轮元数据不变才算稳定。
        } else if same_file_revision(&candidate.file, current) {
            candidate.confirmations = candidate.confirmations.saturating_add(1);
        } else {
            candidate.file = (*current).clone();
            candidate.confirmations = 1;
        }
        if candidate.confirmations >= REQUIRED_STABLE_SCANS {
            stable.push((*current).clone());
            candidates.remove(&key);
        }
    }
    trigger.stability_candidates = candidates.into_values().take(MAX_FILES).collect();
    stable
}

fn scan_watch_trigger(trigger: &mut ProductionTrigger) -> bool {
    let before = trigger.clone();
    let Some(folder_path) = trigger.folder_path.as_deref() else {
        return false;
    };
    match read_folder_snapshot(Path::new(folder_path)) {
        Ok((fingerprint, files)) => {
            if trigger.last_fingerprint.is_none() {
                trigger.last_fingerprint = Some(fingerprint);
                trigger.pending_files = prune_pending(trigger.pending_files.take(), &files);
                trigger.stability_candidates.clear();
                trigger.last_error = None;
                return before != *trigger;
            }
            let changed = changed_files(trigger.last_fingerprint.as_deref(), &files);
            let stable = collect_stable_files(trigger, changed, &files);
            trigger.pending_files = merge_pending(trigger.pending_files.take(), stable, &files);
            trigger.last_fingerprint = Some(fingerprint);
            trigger.last_error = None;
        }
        Err(error) => {
            trigger.last_error = Some(text(&error, 240));
        }
    }
    before != *trigger
}

fn classify_file(name: &str) -> Option<&'static str> {
    let extension = Path::new(name)
        .extension()
        .and_then(|value| value.to_str())?
        .to_ascii_lowercase();
    match extension.as_str() {
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "svg" | "avif" => Some("image"),
        "mp4" | "webm" | "ogg" | "mov" | "avi" | "mkv" | "flv" | "m4v" => Some("video"),
        "mp3" | "wav" | "m4a" | "aac" | "flac" | "opus" => Some("audio"),
        "md" | "txt" | "json" | "yaml" | "yml" | "csv" | "tsv" | "xml" | "html" | "css" | "js"
        | "jsx" | "ts" | "tsx" | "py" | "java" | "c" | "cpp" | "h" | "hpp" | "rs" | "go"
        | "toml" | "ini" | "log" | "sql" | "sh" | "bat" | "ps1" | "prompt" | "srt" | "vtt"
        | "markdown" | "rst" | "org" | "tex" | "cfg" | "conf" | "properties" => Some("text"),
        _ => None,
    }
}

#[derive(Serialize)]
struct FingerprintEntry<'a> {
    n: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    s: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    m: Option<u64>,
}

fn read_folder_snapshot(path: &Path) -> Result<(String, Vec<TriggerFileEntry>), String> {
    let entries = fs::read_dir(path)
        .map_err(|error| format!("无法读取监视文件夹 {}: {error}", path.display()))?;
    let mut files = Vec::new();
    for entry in entries.flatten() {
        if files.len() >= MAX_FILES {
            break;
        }
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().trim().to_string();
        let Some(kind) = classify_file(&name) else {
            continue;
        };
        let metadata = entry.metadata().ok();
        let modified_at = metadata
            .as_ref()
            .and_then(|meta| meta.modified().ok())
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis() as u64);
        files.push(TriggerFileEntry {
            name,
            kind: kind.to_string(),
            size: metadata.as_ref().map(|meta| meta.len()),
            modified_at,
        });
    }
    files.sort_by(|left, right| left.name.to_lowercase().cmp(&right.name.to_lowercase()));
    let fingerprint_entries: Vec<_> = files
        .iter()
        .map(|file| FingerprintEntry {
            n: &file.name,
            s: file.size,
            m: file.modified_at,
        })
        .collect();
    let fingerprint = serde_json::to_string(&fingerprint_entries)
        .map_err(|error| format!("生成文件夹指纹失败: {error}"))?;
    Ok((fingerprint, files))
}

#[derive(Deserialize)]
struct PreviousFingerprintEntry {
    n: String,
    #[serde(default)]
    s: Option<u64>,
    #[serde(default)]
    m: Option<u64>,
}

fn previous_fingerprint(value: Option<&str>) -> HashMap<String, PreviousFingerprintEntry> {
    let Some(value) = value else {
        return HashMap::new();
    };
    if let Ok(entries) = serde_json::from_str::<Vec<PreviousFingerprintEntry>>(value) {
        return entries
            .into_iter()
            .map(|entry| (entry.n.to_lowercase(), entry))
            .collect();
    }
    value
        .split('|')
        .filter_map(|part| part.strip_prefix("file:"))
        .map(|name| {
            let entry = PreviousFingerprintEntry {
                n: name.to_string(),
                s: None,
                m: None,
            };
            (name.to_lowercase(), entry)
        })
        .collect()
}

fn changed_files(fingerprint: Option<&str>, files: &[TriggerFileEntry]) -> Vec<TriggerFileEntry> {
    let previous = previous_fingerprint(fingerprint);
    files
        .iter()
        .filter(|file| match previous.get(&file.name.to_lowercase()) {
            None => true,
            Some(before) if before.s.is_none() && before.m.is_none() => false,
            Some(before) => before.s != file.size || before.m != file.modified_at,
        })
        .cloned()
        .collect()
}

fn prune_pending(
    pending: Option<Vec<TriggerFileEntry>>,
    available: &[TriggerFileEntry],
) -> Option<Vec<TriggerFileEntry>> {
    let names: HashSet<_> = available
        .iter()
        .map(|file| file.name.to_lowercase())
        .collect();
    let remaining: Vec<_> = pending
        .unwrap_or_default()
        .into_iter()
        .filter(|file| names.contains(&file.name.to_lowercase()))
        .take(MAX_FILES)
        .collect();
    (!remaining.is_empty()).then_some(remaining)
}

fn merge_pending(
    pending: Option<Vec<TriggerFileEntry>>,
    changed: Vec<TriggerFileEntry>,
    available: &[TriggerFileEntry],
) -> Option<Vec<TriggerFileEntry>> {
    let available_names: HashSet<_> = available
        .iter()
        .map(|file| file.name.to_lowercase())
        .collect();
    let mut merged = HashMap::new();
    for file in pending.unwrap_or_default() {
        if available_names.contains(&file.name.to_lowercase()) {
            merged.insert(file.name.to_lowercase(), file);
        }
    }
    for file in changed {
        merged.insert(file.name.to_lowercase(), file);
    }
    let mut files: Vec<_> = merged.into_values().collect();
    files.sort_by(|left, right| left.name.to_lowercase().cmp(&right.name.to_lowercase()));
    files.truncate(MAX_FILES);
    (!files.is_empty()).then_some(files)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn schedule() -> ProductionTrigger {
        ProductionTrigger {
            id: "schedule-1".to_string(),
            kind: "schedule".to_string(),
            enabled: true,
            recipe_id: Some("recipe-1".to_string()),
            every_minutes: Some(5),
            created_at: 1_000,
            last_fired_at: Some(1_000),
            ..Default::default()
        }
    }

    #[test]
    fn schedule_waits_for_full_interval() {
        let trigger = schedule();
        assert!(!schedule_due(&trigger, 300_999));
        assert!(schedule_due(&trigger, 301_000));
    }

    #[test]
    fn changed_files_only_returns_additions_or_modified_entries() {
        let before = serde_json::json!([{"n":"a.png","s":10,"m":100}]).to_string();
        let files = vec![
            TriggerFileEntry {
                name: "a.png".to_string(),
                kind: "image".to_string(),
                size: Some(10),
                modified_at: Some(100),
            },
            TriggerFileEntry {
                name: "b.png".to_string(),
                kind: "image".to_string(),
                size: Some(20),
                modified_at: Some(200),
            },
        ];
        assert_eq!(changed_files(Some(&before), &files).len(), 1);
        assert_eq!(changed_files(Some(&before), &files)[0].name, "b.png");
    }

    #[test]
    fn merge_drops_deleted_files_and_keeps_latest_metadata() {
        let pending = Some(vec![TriggerFileEntry {
            name: "a.png".to_string(),
            kind: "image".to_string(),
            size: Some(10),
            modified_at: None,
        }]);
        let changed = vec![TriggerFileEntry {
            name: "b.mp4".to_string(),
            kind: "video".to_string(),
            size: Some(30),
            modified_at: None,
        }];
        let available = changed.clone();
        let merged = merge_pending(pending, changed, &available).unwrap();
        assert_eq!(merged.len(), 1);
        assert_eq!(merged[0].name, "b.mp4");
    }

    #[test]
    fn watched_file_requires_two_identical_scans_before_dispatch() {
        let file = TriggerFileEntry {
            name: "large-image.png".to_string(),
            kind: "image".to_string(),
            size: Some(100),
            modified_at: Some(1_000),
        };
        let mut trigger = ProductionTrigger {
            id: "watch-1".to_string(),
            kind: "watch_folder".to_string(),
            ..Default::default()
        };
        assert!(collect_stable_files(&mut trigger, vec![file.clone()], &[file.clone()]).is_empty());
        assert_eq!(trigger.stability_candidates.len(), 1);

        let stable = collect_stable_files(&mut trigger, Vec::new(), &[file.clone()]);
        assert_eq!(stable, vec![file]);
        assert!(trigger.stability_candidates.is_empty());
    }

    #[test]
    fn changing_file_restarts_stability_confirmation() {
        let first = TriggerFileEntry {
            name: "video.mp4".to_string(),
            kind: "video".to_string(),
            size: Some(100),
            modified_at: Some(1_000),
        };
        let second = TriggerFileEntry {
            size: Some(200),
            modified_at: Some(2_000),
            ..first.clone()
        };
        let mut trigger = ProductionTrigger::default();
        assert!(collect_stable_files(&mut trigger, vec![first.clone()], &[first]).is_empty());
        assert!(
            collect_stable_files(&mut trigger, vec![second.clone()], &[second.clone()]).is_empty()
        );
        assert_eq!(trigger.stability_candidates[0].confirmations, 1);
        assert_eq!(
            collect_stable_files(&mut trigger, Vec::new(), &[second.clone()]),
            vec![second]
        );
    }

    #[test]
    fn completed_fire_key_is_kept_as_a_durable_receipt() {
        let event = ProductionTriggerEvent {
            event_id: "event-1".to_string(),
            fire_key: "schedule:one:1000".to_string(),
            trigger_id: "one".to_string(),
            kind: "schedule".to_string(),
            recipe_id: "recipe".to_string(),
            folder_path: None,
            files: Vec::new(),
            detected_at: 1_000,
            claimed_by: None,
            claim_until: 0,
        };
        let mut data = PersistedRuntime::default();
        remember_started(&mut data, &event, 1_100);
        remember_completed(&mut data, &event, true, 1_200, None);
        assert_eq!(data.receipts.len(), 1);
        assert_eq!(data.receipts[0].fire_key, event.fire_key);
        assert_eq!(data.receipts[0].status, "success");
        assert_eq!(data.receipts[0].completed_at, Some(1_200));
    }

    #[test]
    fn process_lock_replaces_stale_owner_and_cleans_up_its_own_file() {
        let path = std::env::temp_dir().join(format!(
            "qiaodoumay-production-trigger-{}.lock",
            uuid::Uuid::new_v4()
        ));
        fs::write(&path, "999:stale-owner:1").unwrap();
        {
            let guard = acquire_process_lock(&path).unwrap();
            assert!(path.exists());
            assert_eq!(fs::read_to_string(&path).unwrap(), guard.token);
        }
        assert!(!path.exists());
    }
}
