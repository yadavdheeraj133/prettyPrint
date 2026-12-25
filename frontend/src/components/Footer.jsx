import Button from './Button'

const WORD = 'PrettyPrint'.split('')

export default function Footer() {
  return (
    <footer className="bigf">
      <div className="wrap">
        <div className="frow">
          <p>
            Less waiting.
            <br />
            More printing.
          </p>
          <Button variant="violet" to="/order">
            Send a file
          </Button>
        </div>

        <div className="giant" aria-hidden="true">
          {WORD.map((letter, i) => (
            <span key={`${letter}-${i}`}>{letter}</span>
          ))}
        </div>

        <div className="fm mut">
          <span>Files are deleted automatically once your order is ready.</span>
          <span>Live orders from print shops near you.</span>
        </div>
      </div>
    </footer>
  )
}
