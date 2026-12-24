import type { ReactNode } from 'react'
import type { Mood } from './report'

const eyes = (
  <>
    <circle className="bot__eye" cx="28" cy="47" r="4.5" />
    <circle className="bot__eye" cx="50" cy="47" r="4.5" />
  </>
)

/** Eyes are nodes and the mouth is the link between them; the mood only changes how they are drawn. */
const FACES: Record<Mood, ReactNode> = {
  smile: (
    <>
      {eyes}
      <path d="M28 59Q39 69 50 59" />
    </>
  ),
  joy: (
    <>
      <path d="M23 49Q28 41 33 49M45 49Q50 41 55 49" />
      <path className="bot__fill" d="M28 57H50Q48 69 39 69T28 57Z" />
    </>
  ),
  worried: (
    <>
      {eyes}
      <path d="M22 41 31 37M56 41 47 37" />
      <path d="M24 63H32L35 58 40 68 43 63H54" />
    </>
  ),
  idea: (
    <>
      <circle className="bot__eye" cx="28" cy="46" r="5.5" />
      <path d="M45 48Q50 42 55 48" />
      <path d="M31 61Q42 67 51 57" />
    </>
  ),
  sleepy: (
    <>
      <path d="M23 48H33M45 48H55" />
      <circle cx="39" cy="61" r="3" />
    </>
  ),
  dizzy: (
    <>
      <path d="M24 43 32 51M32 43 24 51M46 43 54 51M54 43 46 51" />
      <path d="M25 63Q30 57 34 63T43 63T53 63" />
    </>
  ),
  scan: (
    <>
      {eyes}
      <path d="M32 62H46" strokeDasharray="1 6" />
    </>
  ),
}

export function BotFace({ mood, size }: { mood: Mood; size: number }) {
  return (
    <svg className="bot" data-mood={mood} width={size} height={size} viewBox="0 0 96 96" aria-hidden>
      <g transform="translate(0 5) skewY(-4)">
        <path className="bot__wire" d="M36 26 24 11M42 26 56 9" />
        <circle className="bot__tip--a" cx="24" cy="10" r="4" />
        <circle className="bot__tip--b" cx="56" cy="8" r="4" />
        <path className="bot__tube" d="M82 38 91 43V66L82 71Z" />
        <path className="bot__side" d="M68 25 84 34V74L68 82Z" />
        <path className="bot__foot" d="M18 81H30L28 87H20ZM50 81H62L60 87H52Z" />
        <path className="bot__shell" d="M16 25H69V76L63 82H10V31Z" />
        <path className="bot__screen" d="M20 32H63V70L58 75H15V37Z" />
        <g key={mood} className="bot__face">
          {FACES[mood]}
        </g>
      </g>
    </svg>
  )
}
