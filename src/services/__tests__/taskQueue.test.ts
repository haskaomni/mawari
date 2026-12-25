import { afterEach, describe, expect, it } from 'vitest';
import {
  isTaskActionNeeded,
  isTaskRunning,
  taskQueue,
} from '../taskQueue';

afterEach(() => {
  for (const t of [...taskQueue.getTasks()]) {
    taskQueue.cancelAndRemoveTask(t.id);
  }
});

describe('BackgroundTaskQueue', () => {
  it('tracks multiple concurrent tasks newest-first and notifies subscribers', () => {
    let notified = 0;
    const unsub = taskQueue.subscribe(() => {
      notified++;
    });

    const t1 = taskQueue.createBaseTask({
      id: 't1',
      name: '角色A',
      phase: 'generating_video',
      createdAt: 1000,
    });
    const t2 = taskQueue.createBaseTask({
      id: 't2',
      name: '角色B',
      phase: 'portrait_ready',
      createdAt: 2000,
    });

    expect(notified).toBeGreaterThanOrEqual(2);
    const list = taskQueue.getTasks();
    expect(list.map((t) => t.id)).toEqual([t2.id, t1.id]);

    expect(isTaskRunning(t1)).toBe(true);
    expect(isTaskActionNeeded(t1)).toBe(false);
    expect(isTaskRunning(t2)).toBe(false);
    expect(isTaskActionNeeded(t2)).toBe(true);

    unsub();
  });

  it('updates task fields and cleanly cancels/removes tasks', () => {
    const t = taskQueue.createBaseTask({
      id: 't-edit',
      name: '原始名',
      phase: 'analyzing_video',
      step: 3,
      progress: 10,
    });
    taskQueue.updateTaskFields(t.id, { name: '修改名', progress: 55 });
    expect(taskQueue.getTask(t.id)?.name).toBe('修改名');
    expect(taskQueue.getTask(t.id)?.progress).toBe(55);

    taskQueue.cancelAndRemoveTask(t.id);
    expect(taskQueue.getTask(t.id)).toBeUndefined();
    expect(taskQueue.getTasks()).toHaveLength(0);
  });
});
