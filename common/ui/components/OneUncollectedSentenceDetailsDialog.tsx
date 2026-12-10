import { subtitleReference } from '@project/common/subtitle-reader/subtitle-stream';
import { useTranslation } from 'react-i18next';
import { useCallback } from 'react';
import type { ComponentProps } from 'react';

import StatisticsSentenceDetailsDialog from '@project/common/ui/components/StatisticsSentenceDetailsDialog';
import type { DictionaryProvider } from '@project/common/dictionary-db';
import type { DictionaryStatisticsSentence } from '@project/common/dictionary-statistics';

interface Props
    extends Omit<
        ComponentProps<typeof StatisticsSentenceDetailsDialog>,
        'title' | 'subtitles' | 'onMineSentence' | 'onSeekToSentence'
    > {
    dictionaryProvider: DictionaryProvider;
    mediaId?: string;
}

const OneUncollectedSentenceDetailsDialog: React.FC<Props> = ({ dictionaryProvider, mediaId, ...rest }) => {
    const { t } = useTranslation();
    const iPlusOneLabel = `1 ${t('settings.dictionaryTokenStatus0')}`;

    const handleSeekToSentence = useCallback(
        (sentence: DictionaryStatisticsSentence) => {
            if (!mediaId) {
                return;
            }
            void dictionaryProvider.requestStatisticsSeek(mediaId, sentence.start);
        },
        [mediaId, dictionaryProvider]
    );
    const handleMineSentence = useCallback(
        (sentence: DictionaryStatisticsSentence) => {
            if (!mediaId) {
                return;
            }
            void dictionaryProvider.requestStatisticsMineSentences(mediaId, [subtitleReference(sentence)]);
        },
        [mediaId, dictionaryProvider]
    );

    return (
        <StatisticsSentenceDetailsDialog
            title={iPlusOneLabel}
            subtitles={[iPlusOneLabel]}
            onMineSentence={handleMineSentence}
            onSeekToSentence={handleSeekToSentence}
            {...rest}
        />
    );
};

export default OneUncollectedSentenceDetailsDialog;
