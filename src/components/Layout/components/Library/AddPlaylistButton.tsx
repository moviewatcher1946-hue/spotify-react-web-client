import { Dropdown } from 'antd';
import { AddIcon, NewPlaylistIcon } from '../../../Icons';
import { memo } from 'react';

const MenuItem = ({ title, description }: { title: string; description: string }) => (
  <div className='create-playlist-menu-item'>
    <div className='create-playlist-menu-item__icon'>
      <NewPlaylistIcon className='create-playlist-menu-item__svg' style={{ height: 20, maxWidth: 20, cursor: 'default' }} />
    </div>
    <div className='create-playlist-menu-item__text'>
      <span className='create-playlist-menu-item__title'>{title}</span>
      <span className='create-playlist-menu-item__description'>{description}</span>
    </div>
  </div>
);

const fire = (name: string) => () => window.dispatchEvent(new Event(name));

// The library's plus menu: create a playlist, upload files or a folder to a playlist, browse uncategorized songs, or open Settings.
export const AddPlaylistButton = memo(() => {
  return (
    <Dropdown
      placement='bottomRight'
      trigger={['click']}
      rootClassName='create-playlist-dropdown'
      menu={{
        items: [
          { key: 'create', onClick: fire('synx-library-create'), label: <MenuItem title='Create playlist' description='An empty playlist' /> },
          { key: 'files', onClick: fire('synx-library-upload-files'), label: <MenuItem title='Upload files' description='Add songs to a playlist' /> },
          { key: 'folder', onClick: fire('synx-library-upload-folder'), label: <MenuItem title='Upload folder' description='Its songs become a playlist' /> },
          { key: 'songs', onClick: fire('synx-open-songs'), label: <MenuItem title='Uncategorized songs' description='Songs that are not in any playlist' /> },
          { key: 'settings', onClick: fire('synx-open-settings'), label: <MenuItem title='Settings' description='Music key and Synx connection' /> },
        ],
      }}
    >
      <button className='addButton add-playlist-button' aria-label='Add to your library'>
        <AddIcon />
      </button>
    </Dropdown>
  );
});
