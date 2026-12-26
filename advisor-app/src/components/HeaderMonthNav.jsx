import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import MonthNav from './MonthNav.jsx';

export default function HeaderMonthNav(props) {
  const [host, setHost] = useState(null);
  useEffect(() => { setHost(document.getElementById('header-period-actions')); }, []);
  return host ? createPortal(<MonthNav {...props} />, host) : <MonthNav {...props} />;
}
