import { component, cx } from '../../../lib/component.js'
import { computed } from '../../../lib/state.js'

export const Glyph = component(
  (props) => {
    const shapes = {
      fuel: 'M3 21h12M5 21V4a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v17M5 10h9M14 13h1a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0V9l-4-5M18 5v4h3',
      tools: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 17h6m-3-3v6',
      tasks: 'M9 4h12M9 12h12M9 20h12M2 4l1.5 1.5L6 2M2 12l1.5 1.5L6 10M2 20l1.5 1.5L6 18',
      editHome: 'M3 7h4m4 0h10M3 17h10m4 0h4M9 4v6M15 14v6',
      dashboard: 'M3 11 12 3l9 8M5.5 10v10.5h5v-6h3v6h5V10',
      finances:
        'M4 7V5.5C4 4.7 4.6 4 5.6 4H18v3M4 7h15a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6.5M21 11h-4a2.5 2.5 0 0 0 0 5h4M17 13.5h.1',
      journey:
        'M12 6q-4-3-10-1v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14M5 9q2-.5 4 .5M5 13q2-.5 4 .5M15 9.5q2-1 4-.5',
      more: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0',
      add: 'M4 12h16M12 4v16',
      pin: 'M12 22s7-7.7 7-13a7 7 0 0 0-14 0c0 5.3 7 13 7 13M14.5 9a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0',
      calendar: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 14h1m3 0h1m3 0h1M8 17h1m3 0h1',
      eye: 'M2 12q10-14 20 0-10 14-20 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
      hidden: 'M3 3l18 18M3 12q2-3 4-4m3-2q7-2 12 6l-3 3M4 13q5 7 12 4M10 10q-2 5 4 4',
      brush:
        'M14 3H6a4 4 0 0 0-4 4v7h11v-3h5V7a4 4 0 0 0-4-4ZM6 14v4h2v3h3v-3h2v-4m-7-7h.1m4 0h.1m4 0h.1',
      coffee:
        'M3 8h14v5a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6V8M17 9h2a3 3 0 0 1 0 6h-2M7 2l1 3m4-3 1 3M3 22h15',
      expense: 'M6 2l3 2 3-2 3 2 3-2v20l-3-2-3 2-3-2-3 2ZM9 8h6m-6 4h6m-6 4h3',
      income: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
      work: 'M3 7h18v13H3zM9 7V4h6v3M3 12q9 4 18 0m-9 0v4',
      diary: 'M4 19l1-5L16 3l5 5-11 11-6 1ZM13 6l5 5M4 21h16',
      goal: 'M2 19h20L15 6l-4 7-3-4-6 10ZM15 6V2l5 1.5-5 1.2',
      picture: 'M3 5h18v14H3zM3 17l6-7 5 6 3-4 4 5M16 8.5h.1',
      check: 'M4 12l5 5L20 6',
      left: 'M15 5l-7 7 7 7',
      right: 'M9 5l7 7-7 7',
      clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2',
      close: 'M5 5l14 14M5 19 19 5',
      copy: 'M9 8h11v13H9zM15 5V3H4v13h2',
    }
    const retro = {
      dashboard: 'M2 11h3V8h3V5h3V3h2v2h3v3h3v3h3M5 11v10h5v-7h4v7h5V11',
      finances: 'M3 6h16v3h2v10h-2v2H5v-2H3ZM7 6V3h9v3m5 6h-7v5h7m-4-2h1',
      journey: 'M11 6H8V4H2v15h6v2h8v-2h6V4h-6v2h-3v14M5 9h3m-3 4h3m8-4h3m-3 4h3',
      more: 'M8 5h2V3h4v2h2v6h-2v2h-4v-2H8zM4 21v-4h3v-2h10v2h3v4',
      goal: 'M5 4h14v9h-3v3H8v-3H5ZM5 7H2v4h3m14-4h3v4h-3M12 16v4m-5 1h10',
    }
    const shape = computed(() => shapes[props.name] || shapes.journey)

    return () => (
      <svg
        width={props.size}
        height={props.size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="et-icon"
      >
        <path d={shape.value} className={cx({ 'et-standard': retro[props.name] })} />
        {Boolean(retro[props.name]) && <path d={retro[props.name]} className="et-pixel" />}
      </svg>
    )
  },
  { name: 'Glyph', props: { name: undefined, size: 23 } },
)
