// frappe-gantt 1.x ships no types (DefinitelyTyped's are for 0.x). These are the parts the
// deals timeline uses, as `src/index.js` and `src/bar.js` of 1.2.2 define them.
declare module 'frappe-gantt' {
  export interface GanttTask {
    id: string;
    name: string;
    /** `YYYY-MM-DD`, or a Date. */
    start: string | Date;
    end: string | Date;
    progress?: number;
    /** Ids of the tasks it waits for. */
    dependencies?: string[];
    custom_class?: string;
  }

  export type GanttViewMode = 'Day' | 'Week' | 'Month' | 'Year';

  export interface GanttOptions {
    view_mode?: GanttViewMode;
    language?: string;
    bar_height?: number;
    padding?: number;
    readonly?: boolean;
    readonly_progress?: boolean;
    today_button?: boolean;
    view_mode_select?: boolean;
    popup_on?: 'click' | 'hover';
    popup?: false;
    scroll_to?: 'today' | 'start' | 'end';
    move_dependencies?: boolean;
    on_click?: (task: GanttTask) => void;
    /** `end` is the last moment of the last day. */
    on_date_change?: (task: GanttTask, start: Date, end: Date) => void;
  }

  export default class Gantt {
    constructor(wrapper: HTMLElement | string, tasks: GanttTask[], options?: GanttOptions);
    refresh(tasks: GanttTask[]): void;
    change_view_mode(mode?: GanttViewMode, maintainPosition?: boolean): void;
    /** Scrolls to today. */
    scroll_current(): void;
  }
}
