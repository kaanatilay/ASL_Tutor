// Stable palm-facing illustration. The outline, creases and edit marker
// share one coordinate system, independent of the live viewer's orbit.
const regions = [
  { name: 'Index', marker: [81, 54],
    outline: 'M68 136 Q63 86 64 54 C64 29 92 27 94 53 L99 132 Q85 141 68 136Z',
    folds: 'M70 69 Q79 66 89 69 M72 97 Q83 94 92 97' },
  { name: 'Middle', marker: [116, 30],
    outline: 'M101 131 L100 33 C100 5 132 5 132 32 L131 131 Q115 137 101 131Z',
    folds: 'M106 51 Q116 48 126 51 M106 88 Q116 85 125 88' },
  { name: 'Ring', marker: [152, 47],
    outline: 'M134 131 L137 47 C138 23 168 23 167 49 L163 136 Q148 138 134 131Z',
    folds: 'M142 64 Q151 61 161 65 M140 94 Q150 92 159 96' },
  { name: 'Pinky', marker: [187, 83],
    outline: 'M166 137 L174 84 C177 63 201 65 200 85 L193 150 Q180 147 166 137Z',
    folds: 'M178 98 Q186 97 194 101 M175 119 Q183 118 191 122' },
  { name: 'Thumb', marker: [28, 152],
    outline: 'M72 242 Q54 224 46 201 L16 160 C4 141 21 128 38 141 Q52 151 64 174 Q72 185 83 188 C113 201 113 239 92 252 Q81 251 72 242Z',
    folds: 'M34 172 Q41 164 50 162 M51 198 Q57 187 67 185' },
  { name: 'Palm', marker: [141, 190],
    outline: 'M68 139 Q84 144 100 134 Q116 140 132 134 Q151 142 164 140 Q179 151 193 153 Q194 208 169 248 L167 269 Q132 280 95 269 L94 255 C119 242 115 201 83 185 Q75 182 69 173 Z',
    folds: 'M82 157 Q116 151 145 171 M114 178 Q150 182 179 163 M117 244 Q127 217 109 195 M105 259 Q133 264 159 258' },
]

// Selecting a part only changes the editor panel. The native select offers
// a second way to reach small targets and identifies manual settings by name.
export default function HandSelector({ selected, onSelect, manual }) {
  return <div className="hand-selector">
    <svg viewBox="0 0 212 288" role="group" aria-label="Select hand part">
      <defs>
        <linearGradient id="part-depth" x1="0" y1="0" x2="1" y2=".12">
          <stop stopColor="#21455c" stopOpacity=".18" />
          <stop offset=".24" stopColor="white" stopOpacity=".4" />
          <stop offset=".67" stopColor="white" stopOpacity="0" />
          <stop offset="1" stopColor="#21455c" stopOpacity=".24" />
        </linearGradient>
      </defs>
      {regions.map(({ name, outline, folds, marker: [x, y] }, index) =>
        <g key={name} role="button" tabIndex={0} aria-pressed={selected === index}
          aria-label={'Select ' + name + (manual[index] ? ', manual' : '')}
          onClick={() => onSelect(index)} onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              onSelect(index)
            }
          }}>
          <title>{name}</title>
          <path className="part-outline" d={outline} />
          <path fill="url(#part-depth)" d={outline} />
          <path d={folds} stroke="#284d5b" strokeOpacity=".26" strokeWidth="1.8" strokeLinecap="round" fill="none" />
          {manual[index] && <circle cx={x} cy={y} r="5.5" fill="#155365" stroke="white" strokeWidth="2" />}
        </g>)}
    </svg>
    <select aria-label="Hand part" value={selected} onChange={event => onSelect(Number(event.target.value))}>
      {regions.map(({ name }, i) => <option key={name} value={i}>{name}{manual[i] && ' (manual)'}</option>)}
    </select>
  </div>
}
