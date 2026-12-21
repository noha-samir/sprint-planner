"use client";

/** Dashboard table estimate cells: hours, people and flags for each part of a story. */
import { Fragment } from "react";
import { createPortal } from "react-dom";
import { type StoryPhase } from "@/lib/scheduler/currentPhase";
import { mobileAppLabel, mobileAppName, NO_MOBILE_APP, pickableMobileApps } from "@/lib/settings/boardSettings";
import { useBoardSettings } from "@/lib/settings/boardSettingsClient";
import { jiraQcOutsideSquad } from "@/lib/planner/resourceIdentity";
import {
  type MobileAppFlag,
  type Task,
} from "@/lib/scheduler/types";
import { NumberStepper } from "@/components/common/NumberStepper";
import {
  assigneeLabel,
  assigneePickerHint,
  clampHours,
  openAssigneeInsight,
  toggleName,
} from "./helpers";
import {
  EstimateCell,
} from "./parts";
import type { TaskRowContext } from "./rowContext";

/**
 * The estimate cells of a story (BE, FE, mobile, integration, QC, PM): hours, people and flags.
 * Shown as table columns, or inline in the details panel row under the story.
 */
export function EstimateCells({
  inline,
  task,
  phaseClass,
  ctx,
}: {
  inline: boolean;
  task: Task;
  phaseClass: (phase: StoryPhase) => string;
  ctx: TaskRowContext;
}) {
  const {
    isEditor,
    updateTask,
    assigneePickerOpen,
    toggleAssigneePicker,
    renderTablePickerPortal,
    renderSquadAssigneeOptions,
    beOptions,
    assigneeTagClass,
    resources,
    setInsightResourceName,
    feOptions,
    mobileOptions,
    mobileOptionsOpen,
    toggleMobileOptions,
    mobileOptionsPanelRef,
    mobileOptionsPos,
    setMoStartDateModalId,
    updateIntegrationFlags,
    qcOptions,
    pmOptions,
    canManageSprintLifecycle,
  } = ctx;
  const { mobileApps } = useBoardSettings();
  const appName = mobileAppName(task.mobileApp, mobileApps);
  const jiraQcOutside = jiraQcOutsideSquad(task, resources);
  return (
    <>
      <EstimateCell inline={inline} className="details-group-cell details-group-start min-w-0">
        <div className={`phase-be w-full min-w-0 ${phaseClass("BE")}`}>
          <div className="phase-box-header">
            <div className="phase-col-label">BE Devs</div>
            <NumberStepper
              value={task.beHours}
              min={0}
              max={80}
              disabled={!isEditor}
              className="shrink-0"
              aria-label="Backend hours"
              onChange={(value) => updateTask(task.id, { beHours: clampHours(value ?? 0) })}
            />
          </div>
          <div className="relative">
            {isEditor ? (
              <button
                type="button"
                className="assignee-picker-trigger"
                aria-expanded={assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "be"}
                aria-haspopup="listbox"
                title={assigneePickerHint("backend developers", task.beDevs)}
                onClick={(event) => toggleAssigneePicker(task.id, "be", event.currentTarget)}
              >
                <span className={`min-w-0 truncate ${task.beDevs.length === 0 ? "text-slate-500" : ""}`}>
                  {task.beDevs.length === 0 ? "Choose…" : `${task.beDevs.length} selected`}
                </span>
                <span className="text-slate-400" aria-hidden>
                  ▾
                </span>
              </button>
            ) : (
              <div className="assignee-picker-summary truncate">
                {task.beDevs.length === 0 ? "None" : `${task.beDevs.length} selected`}
              </div>
            )}
            {isEditor
              ? renderTablePickerPortal(
                  task.id,
                  "be",
                  renderSquadAssigneeOptions(beOptions, task.beDevs, (name) =>
                    updateTask(task.id, { beDevs: toggleName(task.beDevs, name) }),
                  ),
                  { multiselectable: true },
                )
              : null}
          </div>
          <div className="flex flex-wrap gap-0.5">
            {task.beDevs.map((name) => (
              <button
                key={name}
                type="button"
                className={assigneeTagClass(name)}
                title={`${name} — planned hours`}
                onClick={() => openAssigneeInsight(name, resources, setInsightResourceName)}
              >
                {assigneeLabel(name, resources)}
              </button>
            ))}
          </div>
        </div>
      </EstimateCell>
      <EstimateCell inline={inline} className="details-group-cell min-w-0">
        <div className={`phase-fe w-full min-w-0 ${phaseClass("FE")}`}>
          <div className="phase-box-header">
            <div className="phase-col-label">FE Devs</div>
            <NumberStepper
              value={task.feHours}
              min={0}
              max={80}
              disabled={!isEditor}
              className="shrink-0"
              aria-label="Frontend hours"
              onChange={(value) => updateTask(task.id, { feHours: clampHours(value ?? 0) })}
            />
          </div>
          <div className="relative">
            {isEditor ? (
              <button
                type="button"
                className="assignee-picker-trigger"
                aria-expanded={assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "fe"}
                aria-haspopup="listbox"
                title={assigneePickerHint("frontend developers", task.feDevs)}
                onClick={(event) => toggleAssigneePicker(task.id, "fe", event.currentTarget)}
              >
                <span className={`min-w-0 truncate ${task.feDevs.length === 0 ? "text-slate-500" : ""}`}>
                  {task.feDevs.length === 0 ? "Choose…" : `${task.feDevs.length} selected`}
                </span>
                <span className="text-slate-400" aria-hidden>
                  ▾
                </span>
              </button>
            ) : (
              <div className="assignee-picker-summary truncate">
                {task.feDevs.length === 0 ? "None" : `${task.feDevs.length} selected`}
              </div>
            )}
            {isEditor
              ? renderTablePickerPortal(
                  task.id,
                  "fe",
                  renderSquadAssigneeOptions(feOptions, task.feDevs, (name) =>
                    updateTask(task.id, { feDevs: toggleName(task.feDevs, name) }),
                  ),
                  { multiselectable: true },
                )
              : null}
          </div>
          <div className="flex flex-wrap gap-0.5">
            {task.feDevs.map((name) => (
              <button
                key={name}
                type="button"
                className={assigneeTagClass(name)}
                title={`${name} — planned hours`}
                onClick={() => openAssigneeInsight(name, resources, setInsightResourceName)}
              >
                {assigneeLabel(name, resources)}
              </button>
            ))}
          </div>
        </div>
      </EstimateCell>
      <EstimateCell inline={inline} className="details-group-cell min-w-0">
        <div className="mobile-phase-row">
          <div
            className={`mobile-phase-platforms${task.needsIos ? " mobile-phase-platforms-split" : ""}`}
          >
            <div className={`phase-android w-full min-w-0 ${phaseClass("Android")}`}>
              <div className="phase-box-header">
                <div className="phase-col-label">Android</div>
                <div className="mobile-header-hours-row">
                  <div className="mobile-meta-info">
                    {task.moStartDate ? (
                      <span
                        className="mobile-meta-chip"
                        title={`Mobile start: ${task.moStartDate}`}
                      >
                        {task.moStartDate.slice(5)}
                      </span>
                    ) : null}
                    {appName ? (
                      <span
                        className="mobile-meta-chip"
                        title={mobileAppLabel(task.mobileApp, mobileApps) ?? undefined}
                      >
                        {appName}
                      </span>
                    ) : null}
                  </div>
                  <NumberStepper
                    value={task.androidHours}
                    min={0}
                    max={80}
                    disabled={!isEditor}
                    className="shrink-0"
                    aria-label="Android hours"
                    onChange={(value) =>
                      updateTask(task.id, { androidHours: clampHours(value ?? 0) })
                    }
                  />
                </div>
              </div>
              <div className="mobile-android-controls">
                <div className="relative min-w-0 mobile-android-choose">
                  {isEditor ? (
                    <button
                      type="button"
                      className="assignee-picker-trigger"
                      aria-expanded={
                        assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "android"
                      }
                      aria-haspopup="listbox"
                      title={assigneePickerHint("Android developers", task.androidDevs)}
                      onClick={(event) => toggleAssigneePicker(task.id, "android", event.currentTarget)}
                    >
                      <span
                        className={`min-w-0 truncate ${task.androidDevs.length === 0 ? "text-slate-500" : ""}`}
                      >
                        {task.androidDevs.length === 0 ? "Choose…" : `${task.androidDevs.length} selected`}
                      </span>
                      <span className="text-slate-400" aria-hidden>
                        ▾
                      </span>
                    </button>
                  ) : (
                    <div className="assignee-picker-summary truncate">
                      {task.androidDevs.length === 0 ? "None" : `${task.androidDevs.length} selected`}
                    </div>
                  )}
                  {isEditor
                    ? renderTablePickerPortal(
                        task.id,
                        "android",
                        renderSquadAssigneeOptions(mobileOptions, task.androidDevs, (name) =>
                          updateTask(task.id, { androidDevs: toggleName(task.androidDevs, name) }),
                        ),
                        { multiselectable: true },
                      )
                    : null}
                </div>
                <button
                  type="button"
                  className={`mobile-options-toggle${
                    mobileOptionsOpen?.taskId === task.id ? " mobile-options-toggle-on" : ""
                  }`}
                  aria-expanded={mobileOptionsOpen?.taskId === task.id}
                  title="Mobile options: app, iOS need and mobile start date"
                  onClick={(event) => toggleMobileOptions(task.id, event.currentTarget)}
                >
                  {mobileOptionsOpen?.taskId === task.id ? "Opts ▴" : "Opts ▾"}
                </button>
                {mobileOptionsOpen?.taskId === task.id && typeof document !== "undefined"
                  ? createPortal(
                      <div
                        ref={mobileOptionsPanelRef}
                        className="mobile-options-panel mobile-options-dropdown-portal"
                        role="region"
                        aria-label="Mobile options"
                        style={{
                          position: "fixed",
                          top: mobileOptionsPos.top,
                          left: mobileOptionsPos.left,
                          width: mobileOptionsPos.width,
                          zIndex: 1000,
                        }}
                      >
                        <div className="mobile-options-row">
                          <span className="mobile-options-label">Start date</span>
                          <button
                            type="button"
                            className="mobile-options-action"
                            disabled={!isEditor}
                            title={
                              task.moStartDate
                                ? `Mobile start: ${task.moStartDate}`
                                : "Optional Mobile start date"
                            }
                            aria-label="Mobile start date"
                            onClick={() => setMoStartDateModalId(task.id)}
                          >
                            {task.moStartDate ? task.moStartDate : "Pick date…"}
                          </button>
                        </div>
                        <div className="mobile-options-row">
                          <span className="mobile-options-label">App</span>
                          {isEditor ? (
                            <select
                              className="mobile-options-action mobile-options-select"
                              value={task.mobileApp ?? NO_MOBILE_APP}
                              aria-label="Mobile app flag"
                              onChange={(event) =>
                                updateTask(task.id, {
                                  mobileApp: event.target.value as MobileAppFlag,
                                })
                              }
                            >
                              <option value={NO_MOBILE_APP}>None</option>
                              {pickableMobileApps(mobileApps, task.mobileApp).map((app) => (
                                <option key={app.id} value={app.id}>
                                  {mobileAppLabel(app.id, mobileApps)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="mobile-options-readonly">
                              {mobileAppLabel(task.mobileApp, mobileApps) ?? "None"}
                            </span>
                          )}
                        </div>
                        <label className="mobile-options-row mobile-options-row-toggle">
                          <span className="mobile-options-label">Needs iOS</span>
                          <input
                            type="checkbox"
                            className="mobile-options-checkbox"
                            disabled={!isEditor}
                            checked={task.needsIos}
                            onChange={(event) => {
                              if (event.target.checked) {
                                updateTask(task.id, { needsIos: true });
                                return;
                              }
                              updateTask(task.id, {
                                needsIos: false,
                                iosHours: 0,
                                iosDevs: [],
                              });
                            }}
                          />
                        </label>
                      </div>,
                      document.body,
                    )
                  : null}
              </div>
              <div className="flex flex-wrap gap-0.5">
                {task.androidDevs.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className={assigneeTagClass(name)}
                    title={`${name} — planned hours`}
                    onClick={() => openAssigneeInsight(name, resources, setInsightResourceName)}
                  >
                    {assigneeLabel(name, resources)}
                  </button>
                ))}
              </div>
            </div>
            {task.needsIos ? (
              <div className={`phase-ios w-full min-w-0 ${phaseClass("IOS")}`}>
                <div className="phase-box-header">
                  <div className="phase-col-label">IOS</div>
                  <NumberStepper
                    value={task.iosHours}
                    min={0}
                    max={80}
                    disabled={!isEditor}
                    className="shrink-0"
                    aria-label="IOS hours"
                    onChange={(value) => updateTask(task.id, { iosHours: clampHours(value ?? 0) })}
                  />
                </div>
                <div className="relative min-w-0">
                  {isEditor ? (
                    <button
                      type="button"
                      className="assignee-picker-trigger"
                      aria-expanded={
                        assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "ios"
                      }
                      aria-haspopup="listbox"
                      title={assigneePickerHint("iOS developers", task.iosDevs)}
                      onClick={(event) => toggleAssigneePicker(task.id, "ios", event.currentTarget)}
                    >
                      <span
                        className={`min-w-0 truncate ${task.iosDevs.length === 0 ? "text-slate-500" : ""}`}
                      >
                        {task.iosDevs.length === 0 ? "Choose…" : `${task.iosDevs.length} selected`}
                      </span>
                      <span className="text-slate-400" aria-hidden>
                        ▾
                      </span>
                    </button>
                  ) : (
                    <div className="assignee-picker-summary truncate">
                      {task.iosDevs.length === 0 ? "None" : `${task.iosDevs.length} selected`}
                    </div>
                  )}
                  {isEditor
                    ? renderTablePickerPortal(
                        task.id,
                        "ios",
                        renderSquadAssigneeOptions(mobileOptions, task.iosDevs, (name) =>
                          updateTask(task.id, { iosDevs: toggleName(task.iosDevs, name) }),
                        ),
                        { multiselectable: true },
                      )
                    : null}
                </div>
                <div className="flex flex-wrap gap-0.5">
                  {task.iosDevs.map((name) => (
                    <button
                      key={name}
                      type="button"
                      className={assigneeTagClass(name)}
                      title={`${name} — planned hours`}
                      onClick={() => openAssigneeInsight(name, resources, setInsightResourceName)}
                    >
                      {assigneeLabel(name, resources)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </EstimateCell>
      <EstimateCell inline={inline} className="details-group-cell min-w-0">
        <div className={`phase-int w-full min-w-0 ${phaseClass("Integration")}`}>
          <div className="phase-box-header">
            <div className="phase-col-label">Integration</div>
            <NumberStepper
              value={task.integrationHours}
              min={0}
              max={80}
              disabled={!isEditor}
              className="shrink-0"
              aria-label="Integration hours"
              onChange={(value) =>
                updateTask(task.id, { integrationHours: clampHours(value ?? 0) })
              }
            />
          </div>
          {(() => {
            const intSelectedCount = [
              task.integrationFlags?.needsDevOps,
              task.integrationFlags?.needsCdc,
              task.integrationFlags?.needsDbSync,
              task.integrationFlags?.needsOtherSquad,
              task.integrationFlags?.needsThirdParty,
            ].filter(Boolean).length;
            return (
              <div className="relative">
                {isEditor ? (
                  <button
                    type="button"
                    className="assignee-picker-trigger"
                    aria-expanded={
                      assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "int"
                    }
                    aria-haspopup="listbox"
                    title="Choose integration needs (DevOps, CDC, DB sync, other squad, third party)"
                    onClick={(event) => toggleAssigneePicker(task.id, "int", event.currentTarget)}
                  >
                    <span className={`min-w-0 truncate ${intSelectedCount === 0 ? "text-slate-500" : ""}`}>
                      {intSelectedCount === 0
                        ? "Choose…"
                        : `${intSelectedCount} selected`}
                    </span>
                    <span className="text-slate-400" aria-hidden>
                      ▾
                    </span>
                  </button>
                ) : (
                  <div className="assignee-picker-summary truncate">
                    {intSelectedCount === 0 ? "None" : `${intSelectedCount} flag${intSelectedCount === 1 ? "" : "s"} on`}
                  </div>
                )}
                {isEditor
                  ? renderTablePickerPortal(
                      task.id,
                      "int",
                      <>
                        <label className="assignee-picker-option">
                          <input
                            type="checkbox"
                            checked={task.integrationFlags?.needsDevOps ?? false}
                            onChange={(event) =>
                              updateIntegrationFlags(task, { needsDevOps: event.target.checked })
                            }
                          />
                          <span>DevOps Needed</span>
                        </label>
                        <label className="assignee-picker-option">
                          <input
                            type="checkbox"
                            checked={task.integrationFlags?.needsCdc ?? false}
                            onChange={(event) =>
                              updateIntegrationFlags(task, { needsCdc: event.target.checked })
                            }
                          />
                          <span>CDC Needed</span>
                        </label>
                        <label className="assignee-picker-option">
                          <input
                            type="checkbox"
                            checked={task.integrationFlags?.needsDbSync ?? false}
                            onChange={(event) =>
                              updateIntegrationFlags(task, { needsDbSync: event.target.checked })
                            }
                          />
                          <span>DB Sync Needed</span>
                        </label>
                        <label className="assignee-picker-option">
                          <input
                            type="checkbox"
                            checked={task.integrationFlags?.needsOtherSquad ?? false}
                            onChange={(event) =>
                              updateIntegrationFlags(task, {
                                needsOtherSquad: event.target.checked,
                              })
                            }
                          />
                          <span>Other Squad Needed</span>
                        </label>
                        <label className="assignee-picker-option">
                          <input
                            type="checkbox"
                            checked={task.integrationFlags?.needsThirdParty ?? false}
                            onChange={(event) =>
                              updateIntegrationFlags(task, { needsThirdParty: event.target.checked })
                            }
                          />
                          <span>Third Party Needed</span>
                        </label>
                      </>,
                      { multiselectable: true },
                    )
                  : null}
              </div>
            );
          })()}
          <div className="flex flex-wrap gap-0.5">
            {task.integrationFlags?.needsDevOps ? (
              <span className="tag bg-white/70 text-current" title="DevOps needed">
                DevOps
              </span>
            ) : null}
            {task.integrationFlags?.needsCdc ? (
              <span className="tag bg-white/70 text-current" title="CDC needed">
                CDC
              </span>
            ) : null}
            {task.integrationFlags?.needsDbSync ? (
              <span className="tag bg-white/70 text-current" title="DB sync needed">
                DB sync
              </span>
            ) : null}
            {task.integrationFlags?.needsOtherSquad ? (
              <span className="tag bg-white/70 text-current" title="Other squad needed">
                Other squad
              </span>
            ) : null}
            {task.integrationFlags?.needsThirdParty ? (
              <span className="tag bg-white/70 text-current" title="Third party needed">
                3rd party
              </span>
            ) : null}
          </div>
        </div>
      </EstimateCell>
      <EstimateCell inline={inline} className="details-group-cell min-w-0">
        <div className={`phase-qc w-full min-w-0 ${phaseClass("QC")}`}>
          <div className="phase-box-header">
            <div className="phase-col-label">QC Eng</div>
            <NumberStepper
              value={task.qcHours}
              min={0}
              max={80}
              disabled={!isEditor}
              className="shrink-0"
              aria-label="QC hours"
              onChange={(value) => updateTask(task.id, { qcHours: clampHours(value ?? 0) })}
            />
          </div>
          <div className="relative">
            {isEditor ? (
              <button
                type="button"
                className="assignee-picker-trigger"
                aria-expanded={assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "qc"}
                aria-haspopup="listbox"
                title={assigneePickerHint("QC engineers", task.qcs)}
                onClick={(event) => toggleAssigneePicker(task.id, "qc", event.currentTarget)}
              >
                <span className={`min-w-0 truncate ${task.qcs.length === 0 ? "text-slate-500" : ""}`}>
                  {task.qcs.length === 0 ? "Choose…" : `${task.qcs.length} selected`}
                </span>
                <span className="text-slate-400" aria-hidden>
                  ▾
                </span>
              </button>
            ) : (
              <div className="assignee-picker-summary truncate">
                {task.qcs.length === 0 ? "None" : `${task.qcs.length} selected`}
              </div>
            )}
            {isEditor
              ? renderTablePickerPortal(
                  task.id,
                  "qc",
                  renderSquadAssigneeOptions(qcOptions, task.qcs, (name) =>
                    updateTask(task.id, { qcs: toggleName(task.qcs, name) }),
                  ),
                  { multiselectable: true },
                )
              : null}
          </div>
          <div className="flex flex-wrap gap-0.5">
            {task.qcs.map((name) => (
              <button
                key={name}
                type="button"
                className={assigneeTagClass(name)}
                title={`${name} — planned hours`}
                onClick={() => openAssigneeInsight(name, resources, setInsightResourceName)}
              >
                {assigneeLabel(name, resources)}
              </button>
            ))}
            {jiraQcOutside ? (
              <span
                className="tag max-w-full truncate bg-amber-100 text-amber-900"
                title={`QC engineer in Jira: ${jiraQcOutside}. Not one of this squad's people (home or borrowed), so Pull could not set them here. Add or borrow them in My People, then pull.`}
              >
                ⚠ Jira: {jiraQcOutside} · not in your people
              </span>
            ) : null}
          </div>
        </div>
      </EstimateCell>
      <EstimateCell inline={inline} className="details-group-cell details-group-end min-w-0 align-top">
        <div className="phase-pm-stack flex min-w-0 flex-col gap-1">
          <div className="phase-pm w-full min-w-0">
            <div className="phase-box-header">
              <div className="phase-col-label">PM</div>
            </div>
            <div className="relative">
              {isEditor ? (
                <button
                  type="button"
                  className="assignee-picker-trigger"
                  aria-expanded={
                    assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "pm"
                  }
                  aria-haspopup="listbox"
                  title={assigneePickerHint("product managers", task.productManagers)}
                  onClick={(event) => toggleAssigneePicker(task.id, "pm", event.currentTarget)}
                >
                  <span
                    className={`min-w-0 truncate ${
                      (task.productManagers?.length ?? 0) === 0 ? "text-slate-500" : ""
                    }`}
                  >
                    {(task.productManagers?.length ?? 0) === 0
                      ? "Choose…"
                      : `${task.productManagers?.length ?? 0} selected`}
                  </span>
                  <span className="text-slate-400" aria-hidden>
                    ▾
                  </span>
                </button>
              ) : (
                <div className="assignee-picker-summary truncate">
                  {(task.productManagers?.length ?? 0) === 0
                    ? "None"
                    : `${task.productManagers?.length ?? 0} selected`}
                </div>
              )}
              {isEditor
                ? renderTablePickerPortal(
                    task.id,
                    "pm",
                    pmOptions.length === 0 ? (
                      <p className="px-2 py-1.5 text-[11px] text-slate-500">
                        No PMs on Resources yet. Add them under Product Manager team.
                      </p>
                    ) : (
                      renderSquadAssigneeOptions(pmOptions, task.productManagers ?? [], (name) =>
                        updateTask(task.id, {
                          productManagers: toggleName(task.productManagers ?? [], name),
                        }),
                      )
                    ),
                    { multiselectable: true },
                  )
                : null}
            </div>
            <div className="flex flex-wrap gap-0.5">
              {(task.productManagers ?? []).map((name) => (
                <button
                  key={name}
                  type="button"
                  className={assigneeTagClass(name)}
                  title={name}
                  onClick={() => openAssigneeInsight(name, resources, setInsightResourceName)}
                >
                  {assigneeLabel(name, resources)}
                </button>
              ))}
            </div>
          </div>
          <div className="phase-pm-buffer-row">
            <span className="phase-pm-buffer-label">Buff</span>
            <NumberStepper
              value={task.bufferHours ?? 0}
              min={0}
              max={80}
              disabled={!canManageSprintLifecycle}
              className="shrink-0"
              title={
                canManageSprintLifecycle
                  ? "Buffer hours after QC (before release)"
                  : "Only EM / Super Admin can set buffer hours"
              }
              aria-label="Buffer hours"
              onChange={(value) => updateTask(task.id, { bufferHours: clampHours(value ?? 0) })}
            />
          </div>
        </div>
      </EstimateCell>
    </>
  );
}
