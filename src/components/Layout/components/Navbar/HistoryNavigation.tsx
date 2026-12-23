import { Space } from 'antd';
import { Link } from 'react-router-dom';
import { memo } from 'react';
import { FaSpotify } from 'react-icons/fa6';

import ForwardBackwardsButton from './ForwardBackwardsButton';

// The Spotify logo, which goes to the home page, followed by the back and forward buttons.
const HistoryNavigation = memo(() => {
  return (
    <Space>
      <Link to='/' aria-label='Home' style={{ display: 'flex', alignItems: 'center', padding: '0 8px' }}>
        <FaSpotify size={32} fill='white' />
      </Link>

      <div className='flex flex-row items-center gap-2 h-full'>
        <ForwardBackwardsButton flip />
        <ForwardBackwardsButton flip={false} />
      </div>
    </Space>
  );
});

export default HistoryNavigation;
