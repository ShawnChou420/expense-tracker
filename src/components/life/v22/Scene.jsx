import { component, cx } from '../../../lib/component.js'
import { computed } from '../../../lib/state.js'
import { themeId, night, scenery } from '../../../services/lifePreferences.js'

export const Scene = component(
  (props) => {
    const style = computed(() => props.variant || themeId.value)

    return () => (
      <div aria-hidden="true" className={cx('et-scene', { 'et-mini': props.small })}>
        {style.value === 'classic' ? (
          <svg
            viewBox="0 0 640 144"
            preserveAspectRatio="xMidYMid slice"
            fill="none"
            stroke="currentColor"
            className="et-skyline"
          >
            <g strokeWidth="2">
              <path d="M0 111h640M0 118h388m28 0h178M30 126h130m81 0h190m52 0h144M7 134h62m129 0h230m52 0h99" />
              <path d="M0 92h382M47 91C135 -12 256 -12 346 92M47 92q150-150 299 0M48 28h18v83H48zm278 0h18v83h-18M44 29h26V17H44zm278 0h26V17h-26" />
              <path d="M89 53v38m25-54v54m26-67v67m26-74v74m27-76v76m26-74v74m27-68v68m26-57v57m26-40v40" />
              <path d="M382 108h235v-7H382zM410 101q-4-23-24-42 33-4 64 31-11-43-43-63 46-1 92 52-7-44-33-70 52 10 74 74 14-25 45-24-17 14-20 42M443 101q20-29 46-30-11 19-10 30m16 0q16-41 59-49-22 27-25 49m6 0q26-31 64-24l-17 24" />
            </g>
          </svg>
        ) : (
          <img
            key={style.value}
            src={scenery(style.value, !props.forceDay && night.value, props.small)}
            loading={props.small ? 'lazy' : 'eager'}
            alt=""
          />
        )}
        {Boolean(!props.small && props.city) && <div className="et-city">{props.city}</div>}
        {Boolean(style.value === 'passport' && !props.small) && (
          <svg
            viewBox="0 0 154 82"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className="et-postmark"
          >
            <circle cx="111" cy="41" r="38" />
            <circle cx="111" cy="41" r="33" />
            <path d="M81 33h60M81 50h60M1 22q8-6 17 0t18 0t18 0t18 0M1 31q8-6 17 0t18 0t18 0t18 0M1 40q8-6 17 0t18 0t18 0t18 0M1 49q8-6 17 0t18 0t18 0t18 0" />
            <g
              textAnchor="middle"
              stroke="none"
              fill="currentColor"
              fontFamily="Georgia,serif"
              fontWeight="700"
              fontSize="11"
            >
              <text x="111" y="26">
                A U S
              </text>
              <text x="111" y="46">
                {props.day ? 'DAY ' + props.day : 'W H V'}
              </text>
              <text x="111" y="64">
                ✦
              </text>
            </g>
          </svg>
        )}
        {Boolean(style.value === 'adventure' && !props.small) && (
          <svg
            viewBox="0 0 320 28"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="et-route"
          >
            <path d="M4 17Q71-7 134 14T264 8T317 18" strokeDasharray="4 5" />
            <circle cx="134" cy="14" r="5" fill="#fff9da" />
          </svg>
        )}
        {Boolean(style.value === 'rpg' && !props.small) && (
          <span className="et-stars">✦ ✧ ✧ ✦</span>
        )}
      </div>
    )
  },
  {
    name: 'Scene',
    props: { variant: undefined, city: undefined, small: false, day: undefined, forceDay: false },
  },
)
