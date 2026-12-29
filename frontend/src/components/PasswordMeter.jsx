export default function PasswordMeter({ id, rating }) {
  return (
    <div className={`password-meter ${rating.status}`}>
      <div className="password-meter-bars" aria-hidden="true">
        {[1, 2, 3, 4].map(bar => <span key={bar} className={bar <= rating.level ? 'filled' : undefined} />)}
      </div>
      <p id={id} aria-live="polite">{rating.hint}</p>
    </div>
  );
}
