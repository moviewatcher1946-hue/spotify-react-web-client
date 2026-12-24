/* eslint-disable jsx-a11y/alt-text */
import { Col, message, Modal, Row } from 'antd';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import ProForm, { ProFormText, ProFormTextArea } from '@ant-design/pro-form';

// Redux
import { refreshPlaylist } from '../../store/slices/playlist';
import { useAppDispatch, useAppSelector } from '../../store/store';
import { yourLibraryActions } from '../../store/slices/yourLibrary';
import { editPlaylistModalActions } from '../../store/slices/editPlaylistModal';

// Utils
import { useTranslation } from 'react-i18next';

// Services
import { playlistService } from '../../services/playlists';

// Constants
import { PLAYLIST_DEFAULT_IMAGE } from '../../constants/spotify';

// Interfaces
import type { FormInstance } from 'antd/lib';

// Shrinks the photo to at most 512 pixels, as a JPEG. A full-size photo is several megabytes, which is too big to
// save with the playlists, so the save used to fail for some playlists. A small JPEG always saves.
const shrinkToJpeg = (file: File): Promise<{ base64: string; type: string }> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 512;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        return reject(new Error('Could not read that photo.'));
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      URL.revokeObjectURL(url);
      resolve({ base64: dataUrl.split(',')[1], type: 'image/jpeg' });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that photo.'));
    };
    img.src = url;
  });

// The reason the save failed, as Synx or Spotimix reported it.
const reasonOf = (error: any): string =>
  error?.response?.data?.error?.message || error?.response?.data?.error || error?.message || 'Failed to update playlist';

export const EditPlaylistModal = memo(() => {
  const dispatch = useAppDispatch();
  const formRef = useRef<FormInstance>(null);
  const { t } = useTranslation(['playlist']);
  const currentPlaylist = useAppSelector((state) => state.playlist.playlist);
  const playlist = useAppSelector((state) => state.editPlaylistModal.playlist);

  const [file, setFile] = useState<File>();
  const [fileUrl, setFileUrl] = useState<string>();
  const [loading, setLoading] = useState<boolean>(false);

  function handleChange(e: any) {
    if (!e.target.files.length) {
      setFileUrl('');
      setFile(undefined);
      return;
    }
    const url = URL.createObjectURL(e.target.files[0]);
    setFileUrl(url);
    setFile(e.target.files[0]);
  }

  useEffect(() => {
    if (playlist) {
      formRef.current?.setFieldsValue({
        name: playlist.name,
        description: playlist.description,
      });
    }
  }, [playlist]);

  const onClose = useCallback(() => {
    dispatch(editPlaylistModalActions.setPlaylist({ playlist: null }));
  }, [dispatch]);

  return (
    <>
      <Modal
        centered
        width={550}
        footer={null}
        open={!!playlist}
        onCancel={() => onClose()}
        title={
          <h1
            style={{
              fontWeight: 700,
              fontSize: '1.5rem',
              marginBlockStart: 0,
              paddingBlockEnd: 8,
              color: 'white',
            }}
          >
            {t('Edit details')}
          </h1>
        }
      >
        <ProForm
          formRef={formRef}
          style={{ marginTop: 10 }}
          onFinish={async (values) => {
            try {
              setLoading(true);
              const promises = [playlistService.changePlaylistDetails(playlist!.id, values)];
              if (file) {
                const small = await shrinkToJpeg(file);
                promises.push(playlistService.changePlaylistImage(playlist!.id, small.base64, small.type));
              }
              await Promise.all(promises);
              message.success('Playlist updated successfully');
              setLoading(false);

              if (currentPlaylist) {
                if (playlist?.id === currentPlaylist.id) {
                  dispatch(refreshPlaylist(currentPlaylist.id));
                  dispatch(yourLibraryActions.fetchMyPlaylists());
                }
              } else {
                dispatch(yourLibraryActions.fetchMyPlaylists());
              }

              dispatch(editPlaylistModalActions.setPlaylist({ playlist: null }));

              return true;
            } catch (error) {
              setLoading(false);
              message.error(reasonOf(error));
              return false;
            }
          }}
          submitter={{
            render: (props) => (
              <div>
                <div style={{ textAlign: 'right' }}>
                  <button
                    disabled={loading}
                    className='edit-playlist-submit-button'
                    onClick={props.submit || props.onSubmit}
                  >
                    <span>{t('Save')}</span>
                  </button>
                </div>
              </div>
            ),
          }}
        >
          <Row gutter={[16, 16]}>
            <Col span={8}>
              <div className='playlist-img-container'>
                <div className='playlist-img-overlay'>
                  <div className='playlist-img-overlay-container'>
                    <button aria-haspopup='true'>
                      <div className='icon'>
                        <svg
                          data-encore-id='icon'
                          role='img'
                          height={50}
                          width={50}
                          aria-hidden='true'
                          viewBox='0 0 24 24'
                          style={{ margin: '0 auto' }}
                        >
                          <path d='M17.318 1.975a3.329 3.329 0 1 1 4.707 4.707L8.451 20.256c-.49.49-1.082.867-1.735 1.103L2.34 22.94a1 1 0 0 1-1.28-1.28l1.581-4.376a4.726 4.726 0 0 1 1.103-1.735L17.318 1.975zm3.293 1.414a1.329 1.329 0 0 0-1.88 0L5.159 16.963c-.283.283-.5.624-.636 1l-.857 2.372 2.371-.857a2.726 2.726 0 0 0 1.001-.636L20.611 5.268a1.329 1.329 0 0 0 0-1.879z'></path>
                        </svg>
                        <span data-encore-id='text'>{t('Choose photo')}</span>
                      </div>
                    </button>
                    <input type='file' onChange={handleChange} accept='image/.jpg, image/.jpeg' />
                  </div>
                </div>
                <img
                  src={
                    fileUrl
                      ? fileUrl
                      : playlist?.images && playlist?.images.length
                      ? playlist?.images[0].url
                      : PLAYLIST_DEFAULT_IMAGE
                  }
                  alt=''
                  className='playlist-img'
                />
              </div>
            </Col>
            <Col span={16}>
              <ProFormText
                placeholder={'Add a name'}
                name={'name'}
                rules={[{ required: true, message: '' }]}
              />
              <ProFormTextArea
                name={'description'}
                placeholder={'Add an optional description'}
                fieldProps={{ autoSize: { minRows: 4 } }}
              />
            </Col>
          </Row>
        </ProForm>
      </Modal>
    </>
  );
});

EditPlaylistModal.displayName = 'EditPlaylistModal';
