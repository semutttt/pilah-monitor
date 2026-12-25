import type { ReactNode } from 'react'

const snow = '#fff'

/** Tong sampah dengan titik asal di tengah alasnya. */
function Bin({ x, body, shade, lid, festive, children }: { x: number; body: string; shade: string; lid: string; festive: boolean; children: ReactNode }) {
  return <g transform={`translate(${x} 352)`}>
    <path d='M-44-96H44L36 0H-36Z' fill={body}/>
    <path d='M22-96H44L36 0H18Z' fill={shade}/>
    <rect x='-50' y='-108' width='100' height='14' rx='6' fill={lid}/>
    {festive && <path d='M-48-107c4-9 14-8 18-5 6-7 18-6 22 0 7-6 17-5 21 1 6-5 20-5 25 4z' fill={snow}/>}
    <circle cy='-48' r='22' fill='#f4fbf2'/>
    {children}
  </g>
}

const bulbs = [[166, 105, '#ef4b55'], [190, 113, '#eda62b'], [215, 117, '#5fc27e'], [240, 118, '#4a9fd8'], [265, 117, '#ef4b55'], [290, 113, '#eda62b'], [314, 105, '#5fc27e']] as const

export function LoginIllustration({ festive }: { festive: boolean }) {
  return <svg className='login-illustration' viewBox='0 0 480 400' role='img' aria-label='Alat pemilah mengarahkan sampah ke tong organik dan anorganik'>
    <path d='M92 74C150 8 262 30 336 44c86 16 124 84 112 158-10 66-52 72-80 118-34 54-128 66-202 48C74 346 18 300 28 222c7-58 22-100 64-148Z' fill='#d3e8d8'/>
    <path d='M126 118c54-48 150-46 216-22 66 26 76 94 50 150-28 62-98 88-170 82-82-6-136-46-138-108-2-44 12-76 42-102Z' fill='#b4d6bf'/>
    <g fill='#d3e8d8'><circle cx='50' cy='52' r='20'/><circle cx='448' cy='330' r='15'/><circle cx='20' cy='338' r='11'/><circle cx='420' cy='26' r='10'/></g>
    <ellipse cx='240' cy='356' rx='196' ry='17' fill='#8dbb9c'/>

    {/* Tanaman */}
    <g stroke='#2f7350' strokeWidth='3' strokeLinecap='round' fill='#3f8f63'>
      <path d='M64 354V286' fill='none'/><path d='M64 322c-24-2-32-18-32-32 20 0 32 12 32 32Z'/><path d='M64 302c22-2 30-18 30-32-20 0-30 14-30 32Z'/>
      <path d='M422 354V296' fill='none'/><path d='M422 328c22-2 28-16 28-28-18 0-28 10-28 28Z'/><path d='M422 312c-20-2-28-16-28-28 18 0 28 12 28 28Z'/>
    </g>

    {/* Saluran ke kedua tong */}
    <path d='M216 200C214 230 158 212 152 248' fill='none' stroke='#2b5f45' strokeWidth='30'/>
    <path d='M264 200C266 230 322 212 328 248' fill='none' stroke='#2b5f45' strokeWidth='30'/>
    <path d='M210 206c-6 16-52 8-62 34M258 206c8 14 54 10 64 34' fill='none' stroke='#4b8a68' strokeWidth='5' strokeLinecap='round'/>

    {/* Alat pemilah */}
    <path d='M182 74H298L278 104H202Z' fill='#4b8a68'/>
    <rect x='174' y='66' width='132' height='12' rx='5' fill='#23573d'/>
    <rect x='172' y='102' width='136' height='104' rx='14' fill='#173f2c'/>
    <rect x='188' y='120' width='76' height='40' rx='6' fill='#b8f0ae'/>
    <path d='M196 148l12-10 11 6 14-15 11 8 12-6' fill='none' stroke='#23573d' strokeWidth='3.5' strokeLinecap='round' strokeLinejoin='round'/>
    <circle cx='285' cy='130' r='6' fill='#c1efa9' className='login-pulse'/><circle cx='285' cy='150' r='6' fill='#eda62b'/>
    <g fill='#4b8a68'><rect x='190' y='174' width='100' height='5' rx='2.5'/><rect x='190' y='186' width='70' height='5' rx='2.5'/></g>

    {/* Sinyal WiFi */}
    <g fill='none' stroke='#2f7350' strokeWidth='5' strokeLinecap='round' className='login-pulse'><path d='M338 112q9 14 0 28'/><path d='M352 102q16 24 0 48'/><path d='M366 92q23 34 0 68'/></g>

    <Bin x={152} body='#4fa06f' shade='#3c875a' lid='#2f7350' festive={festive}>
      <path d='M-11-38c-3-18 9-25 23-24 1 16-7 27-23 24Zm-3 5 14-16' fill='#4fa06f' stroke='#2f7350' strokeWidth='2.5' strokeLinecap='round'/>
    </Bin>
    <Bin x={328} body='#e3b04f' shade='#cb9636' lid='#a87722' festive={festive}>
      <path d='M-4-63h8v5l4 6v18q0 3-3 3H-5q-3 0-3-3v-18l4-6Z' fill='#e3b04f' stroke='#a87722' strokeWidth='2.5' strokeLinejoin='round'/>
    </Bin>

    {/* Sampah yang masuk */}
    <g className='login-float'><path d='M206 40c-6-22 10-34 30-32 0 22-10 36-30 32Z' fill='#4fa06f'/><path d='M200 47l22-25' stroke='#2f7350' strokeWidth='3' strokeLinecap='round'/></g>
    <g className='login-float login-float-late'><g transform='rotate(18 272 32)'><path d='M267 8h10v8l6 8v28q0 4-4 4h-14q-4 0-4-4V24l6-8Z' fill='#7fb9d6'/><rect x='261' y='30' width='22' height='12' fill='#eaf6fb'/><rect x='266' y='4' width='12' height='6' rx='2' fill='#345c70'/></g></g>

    {/* Kartu data pemantauan */}
    <g className='login-float login-float-late'>
      <rect x='34' y='112' width='98' height='72' rx='12' fill='#fff' stroke='#c4dccb' strokeWidth='2'/>
      <rect x='46' y='124' width='40' height='6' rx='3' fill='#b4d6bf'/>
      <g fill='#4fa06f'><rect x='48' y='154' width='12' height='18' rx='3'/><rect x='66' y='144' width='12' height='28' rx='3'/><rect x='102' y='138' width='12' height='34' rx='3'/></g><rect x='84' y='150' width='12' height='22' rx='3' fill='#e3b04f'/>
    </g>

    {festive && <g>
      <path d='M154 100q86 34 172 0' fill='none' stroke='#0e2017' strokeWidth='2.5'/>
      {bulbs.map(([x, y, color], i) => <ellipse key={x} cx={x} cy={y + 7} rx='4.5' ry='6.5' fill={color} className={i % 2 ? 'login-pulse' : 'login-pulse login-pulse-late'}/>)}
    </g>}
  </svg>
}
