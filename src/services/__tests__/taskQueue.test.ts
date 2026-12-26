import { afterEach, describe, expect, it, vi } from 'vitest';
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

  it('withVideoDecoderLock rejects immediately without executing fn when signal is already aborted', async () => {
    const ac = new AbortController();
    ac.abort();
    const fn = vi.fn(async () => 'should-not-run');

    await expect(
      taskQueue.withVideoDecoderLock('task-pre-aborted', fn, ac.signal)
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fn).not.toHaveBeenCalled();
  });

  it('withVideoDecoderLock aborts queued waiter without executing fn while preserving serialization for later waiters', async () => {
    let releaseTask1!: () => void;
    const task1Started = new Promise<void>((res) => {
      void taskQueue.withVideoDecoderLock('task-1', async () => {
        res();
        await new Promise<void>((done) => {
          releaseTask1 = done;
        });
        return 't1';
      });
    });

    await task1Started;

    // Task 2 queues behind Task 1, then aborts while queued
    const ac2 = new AbortController();
    const fn2 = vi.fn(async () => 't2');
    const p2 = taskQueue.withVideoDecoderLock('task-2', fn2, ac2.signal);

    // Task 3 queues behind Task 2
    let task3Entered = false;
    const fn3 = vi.fn(async () => {
      task3Entered = true;
      return 't3';
    });
    const p3 = taskQueue.withVideoDecoderLock('task-3', fn3);

    // Abort Task 2 while Task 1 is STILL holding the lock
    ac2.abort();
    await expect(p2).rejects.toMatchObject({ name: 'AbortError' });
    expect(fn2).not.toHaveBeenCalled();

    // Task 3 MUST still wait for Task 1 (no concurrent execution!)
    await new Promise((r) => setTimeout(r, 15));
    expect(task3Entered).toBe(false);

    // Release Task 1 -> Task 3 now runs cleanly
    releaseTask1();
    await expect(p3).resolves.toBe('t3');
    expect(fn3).toHaveBeenCalledTimes(1);
    expect(fn2).not.toHaveBeenCalled();
  });
});
